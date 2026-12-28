import { timingSafeEqual } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Device, devices, type User, users } from "./db/schema";
import { ProtocolError } from "./protocol";
import { hashRecoveryCode, newRecoveryCode } from "./recovery-code";
import { revised } from "./revision";
import { unseal } from "./sealed";
import { decodeSecret, stepOfCode } from "./totp";

// What sign-in asks for besides the master password while TOTP is on: a code, the token of a
// remembered device or the recovery code. The answers follow Vaultwarden 1.38.0
// (src/api/identity.rs), https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

/** From the TwoFactorProviderType enum of the clients. The server has no others. */
const AUTHENTICATOR = "0";
const REMEMBER = "5";
const RECOVERY_CODE = "8";

const REMEMBER_TOKEN_BYTES = 32;
/** From the code, however often the device signs in. */
const REMEMBER_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/** The fields of the sign-in form. A client sends all of them or none. */
export interface SecondFactor {
  provider: string | undefined;
  token: string | undefined;
  remember: boolean;
}

/** What the sign-in changes about the device. Without the fields it stays remembered, or not. */
export type Remembering = Partial<Pick<Device, "rememberTokenHash" | "rememberTokenExpiresAt">>;

interface Passed {
  remembering: Remembering;
  /** For the client to keep, and to send at the next sign-in in place of a code. */
  rememberToken?: string;
}

/** By `TwoFactorProviders2` clients know to ask for a code, and what kind of code. */
export const CODE_REQUIRED = {
  error: "invalid_grant",
  error_description: "Two factor required.",
  TwoFactorProviders: [AUTHENTICATOR],
  TwoFactorProviders2: { [AUTHENTICATOR]: null },
  MasterPasswordPolicy: { Object: "masterPasswordPolicy" },
};

/**
 * Checks the second factor of a user whose password has been checked: nobody else may learn that
 * there is one. Returns null if the client has to ask the user for a code.
 */
export async function checkSecondFactor(
  env: Env,
  user: User,
  deviceIdentifier: string,
  { provider, token, remember }: SecondFactor,
): Promise<Passed | null> {
  if (user.totpSecret === null) return { remembering: {} };
  if (!token || !provider || !/^\d+$/.test(provider)) return null;

  if (provider === REMEMBER) {
    const isRemembered = await checkRememberToken(env.DB, user, deviceIdentifier, token);
    return isRemembered ? { remembering: {} } : null;
  }
  if (provider === AUTHENTICATOR && (await useCode(env, user, user.totpSecret, token))) {
    return remember ? newRememberToken(user) : { remembering: FORGOTTEN };
  }
  if (provider === RECOVERY_CODE && (await useRecoveryCode(env, user, token))) {
    return { remembering: FORGOTTEN };
  }
  // The one place where a guess fails, for a limit on attempts to count. The web vault looks for
  // "Two-step token is invalid" to say that the recovery code is wrong.
  throw new ProtocolError("Two-step token is invalid. Try again.");
}

/** Whether the code is good. It then is not any more, nor are those of the time before it. */
async function useCode(env: Env, user: User, sealedSecret: string, code: string) {
  const secret = await unseal(env, "TOTP secret", user.id, sealedSecret);
  const step = await stepOfCode(decodeSecret(secret), code, new Date());
  if (step === undefined) return false;
  const used = await drizzle(env.DB)
    .update(users)
    .set({ totpLastStep: step })
    // In the statement and not before it: of two requests with one code only the first may pass.
    .where(
      and(eq(users.id, user.id), eq(users.totpSecret, sealedSecret), lt(users.totpLastStep, step)),
    )
    .returning({ id: users.id });
  return used.length > 0;
}

const isSame = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Whether the recovery code is good. TOTP then is off, and the user has another recovery code. */
async function useRecoveryCode(env: Env, user: User, code: string) {
  const hash = await hashRecoveryCode(code);
  if (!user.recoveryCodeHash || !isSame(hash, user.recoveryCodeHash)) return false;
  const used = await drizzle(env.DB)
    .update(users)
    .set({
      totpSecret: null,
      totpLastStep: null,
      ...(await newRecoveryCode(env, user.id)),
      ...revised(),
    })
    .where(and(eq(users.id, user.id), eq(users.recoveryCodeHash, hash)))
    .returning({ id: users.id });
  return used.length > 0;
}

const FORGOTTEN: Remembering = { rememberTokenHash: null, rememberTokenExpiresAt: null };

/**
 * Ties the token to the authenticator and to the security stamp: when either changes, no device is
 * remembered any longer, even one that signs in at that moment.
 */
async function hashRememberToken(token: string, { totpSecret, securityStamp }: User) {
  const bound = new TextEncoder().encode(JSON.stringify([token, totpSecret, securityStamp]));
  return Buffer.from(await crypto.subtle.digest("SHA-256", bound)).toString("base64");
}

async function newRememberToken(user: User): Promise<Passed> {
  const bytes = crypto.getRandomValues(new Uint8Array(REMEMBER_TOKEN_BYTES));
  const rememberToken = Buffer.from(bytes).toString("base64url");
  return {
    rememberToken,
    remembering: {
      rememberTokenHash: await hashRememberToken(rememberToken, user),
      rememberTokenExpiresAt: new Date(Date.now() + REMEMBER_LIFETIME_MS),
    },
  };
}

async function checkRememberToken(
  db: D1Database,
  user: User,
  deviceIdentifier: string,
  token: string,
): Promise<boolean> {
  const device = await drizzle(db)
    .select({ hash: devices.rememberTokenHash, expiresAt: devices.rememberTokenExpiresAt })
    .from(devices)
    .where(and(eq(devices.userId, user.id), eq(devices.identifier, deviceIdentifier)))
    .get();
  if (!device?.hash || !device.expiresAt || device.expiresAt <= new Date()) return false;
  return isSame(await hashRememberToken(token, user), device.hash);
}
