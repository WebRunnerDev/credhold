import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { sign, verify } from "hono/jwt";
import { z } from "zod";
import { confirmPassword } from "../accounts/accounts.routes";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { limitBody, readBody } from "../http/body";
import { ProtocolError } from "../http/protocol-error";
import { newRecoveryCode } from "./recovery-code";
import { seal, unseal } from "./sealed";
import { serverKey } from "./server-keys";
import { signedIn } from "./sessions";
import { decodeSecret, randomSecret, SECRET_FORMAT, stepOfCode } from "./totp";

// Turning TOTP on and off. What it changes at sign-in is in second-factor.ts. The answers follow
// Vaultwarden 1.38.0 (src/api/core/two_factor), https://github.com/dani-garcia/vaultwarden, licensed
// under AGPL-3.0. Of the ways of two-step login that clients know there is only the authenticator.
// The paths of the others, such as /get-email and /get-webauthn, do not exist.

const smallBody = limitBody(16 * 1024);

/** Its number in the TwoFactorProviderType enum of the clients. */
const AUTHENTICATOR = 0;

export const twoFactor = new Hono<{ Bindings: Env }>();

twoFactor.get("/", signedIn, (c) => {
  const isOn = c.var.session.user.totpSecret !== null;
  return c.json({
    data: isOn ? [{ enabled: true, type: AUTHENTICATOR, object: "twoFactorProvider" }] : [],
    object: "list",
    continuationToken: null,
  });
});

/** The current secret, or undefined while TOTP is off. */
const secretOf = async (env: Env, { id, totpSecret }: User) =>
  totpSecret === null ? undefined : unseal(env, "TOTP secret", id, totpSecret);

// Clients ask for the master password once, when they get the secret. Turning TOTP on or off then
// takes a token instead, which is good for this secret, for as long as the official server lets it be.
const VERIFICATION_LIFETIME_S = 30 * 60;
const ALGORITHM = "HS256";

const verificationClaims = (user: User, secret: string) => ({
  sub: user.id,
  sstamp: user.securityStamp,
  secret,
});

async function writeVerificationToken(env: Env, user: User, secret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + VERIFICATION_LIFETIME_S;
  const key = await serverKey(env, "user verification token");
  return sign({ ...verificationClaims(user, secret), exp }, key, ALGORITHM);
}

async function checkVerificationToken(env: Env, user: User, secret: string, token: string) {
  const key = await serverKey(env, "user verification token");
  const claims = await verify(token, key, ALGORITHM).catch(() => null);
  const expected = Object.entries(verificationClaims(user, secret));
  if (!claims || expected.some(([name, value]) => claims[name] !== value)) {
    throw new ProtocolError("User verification failed");
  }
}

const passwordRequest = z.object({ masterPasswordHash: z.string() });

/** Offers a new secret while TOTP is off. It is not stored until a code proves that it was taken. */
twoFactor.post("/get-authenticator", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, passwordRequest);
  const { user } = c.var.session;
  await confirmPassword(masterPasswordHash, user);
  const current = await secretOf(c.env, user);
  const key = current ?? randomSecret();
  return c.json({
    authenticator: { enabled: current !== undefined, key },
    userVerificationToken: await writeVerificationToken(c.env, user, key),
    object: "twoFactorAuthenticator",
  });
});

const disableRequest = z.object({
  key: z.string().regex(SECRET_FORMAT),
  userVerificationToken: z.string(),
});
const enableRequest = disableRequest.extend({ token: z.string() });

twoFactor.put("/authenticator", signedIn, smallBody, async (c) => {
  const { key, token, userVerificationToken } = await readBody(c, enableRequest);
  const { user } = c.var.session;
  await checkVerificationToken(c.env, user, key, userVerificationToken);
  const step = await stepOfCode(decodeSecret(key), token.trim(), new Date());
  if (step === undefined) throw new ProtocolError("Invalid TOTP code");

  const { recoveryCode, recoveryCodeHash } = await newRecoveryCode(c.env, user.id);
  const db = drizzle(c.env.DB);
  const updated = await db
    .update(users)
    .set({
      totpSecret: await seal(c.env, "TOTP secret", user.id, key),
      // This code cannot be used again to sign in.
      totpLastStep: step,
      // The user may have written the one they have down.
      recoveryCode: sql`coalesce(${users.recoveryCode}, ${recoveryCode})`,
      recoveryCodeHash: sql`coalesce(${users.recoveryCodeHash}, ${recoveryCodeHash})`,
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        // Another window may have turned it on with another secret, which is in the authenticator now.
        isNull(users.totpSecret),
        // The code may have been used before TOTP was turned off, and with this very secret.
        or(isNull(users.totpLastStep), lt(users.totpLastStep, step)),
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) {
    // Read anew: another request may have changed either since this one began.
    const current = await db
      .select({ totpSecret: users.totpSecret })
      .from(users)
      .where(eq(users.id, user.id))
      .get();
    const isOff = current?.totpSecret === null;
    throw new ProtocolError(isOff ? "Invalid TOTP code" : "TOTP is already turned on");
  }
  return c.json({ authenticator: { enabled: true, key }, object: "twoFactorAuthenticatorUpdate" });
});

twoFactor.delete("/authenticator", signedIn, smallBody, async (c) => {
  const { key, userVerificationToken } = await readBody(c, disableRequest);
  const { user } = c.var.session;
  await checkVerificationToken(c.env, user, key, userVerificationToken);
  if (user.totpSecret === null) return c.body(null, 200);
  if ((await secretOf(c.env, user)) !== key) {
    throw new ProtocolError("This is not the current authenticator");
  }
  await drizzle(c.env.DB)
    .update(users)
    .set({ totpSecret: null, ...revised() })
    .where(and(eq(users.id, user.id), eq(users.totpSecret, user.totpSecret)));
  return c.body(null, 200);
});

/** Null until TOTP is first turned on: clients then say that there is none yet. */
twoFactor.post("/get-recover", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, passwordRequest);
  const { user } = c.var.session;
  await confirmPassword(masterPasswordHash, user);
  const code =
    user.recoveryCode && (await unseal(c.env, "recovery code", user.id, user.recoveryCode));
  return c.json({ code, object: "twoFactorRecover" });
});
