import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { sign, verify } from "hono/jwt";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { type Confirmation, confirmPassword } from "./passwords";
import { newRecoveryCode } from "./recovery-code";
import { seal, unseal } from "./sealed";
import { serverKey } from "./server-keys";
import { decodeSecret, randomSecret, stepOfCode } from "./totp";

// Turning TOTP on and off. What it changes at sign-in is in second-factor.ts.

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

/** Offers a new secret while TOTP is off. It is not stored until a code proves that it was taken. */
export async function readAuthenticator(env: Env, user: User, confirmation: Confirmation) {
  await confirmPassword(env, user, confirmation);
  const current = await secretOf(env, user);
  const secret = current ?? randomSecret();
  return {
    isOn: current !== undefined,
    secret,
    verificationToken: await writeVerificationToken(env, user, secret),
  };
}

interface Verified {
  secret: string;
  /** From `readAuthenticator`. */
  verificationToken: string;
}

export async function turnTotpOn(
  env: Env,
  user: User,
  { secret, verificationToken, code }: Verified & { code: string },
): Promise<void> {
  await checkVerificationToken(env, user, secret, verificationToken);
  const step = await stepOfCode(decodeSecret(secret), code, new Date());
  if (step === undefined) throw new ProtocolError("Invalid TOTP code");

  const { recoveryCode, recoveryCodeHash } = await newRecoveryCode(env, user.id);
  const db = drizzle(env.DB);
  const updated = await db
    .update(users)
    .set({
      totpSecret: await seal(env, "TOTP secret", user.id, secret),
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
}

export async function turnTotpOff(
  env: Env,
  user: User,
  { secret, verificationToken }: Verified,
): Promise<void> {
  await checkVerificationToken(env, user, secret, verificationToken);
  if (user.totpSecret === null) return;
  if ((await secretOf(env, user)) !== secret) {
    throw new ProtocolError("This is not the current authenticator");
  }
  await drizzle(env.DB)
    .update(users)
    .set({ totpSecret: null, ...revised() })
    .where(and(eq(users.id, user.id), eq(users.totpSecret, user.totpSecret)));
}

/** Null until TOTP is first turned on. */
export async function readRecoveryCode(env: Env, user: User, confirmation: Confirmation) {
  await confirmPassword(env, user, confirmation);
  return user.recoveryCode && (await unseal(env, "recovery code", user.id, user.recoveryCode));
}
