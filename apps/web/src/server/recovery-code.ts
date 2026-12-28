import { seal } from "./sealed";
import { randomSecret } from "./totp";

/** Clients show the code in groups of four, and some send it in lowercase. */
const normalize = (code: string) => code.replace(/\s/g, "").toUpperCase();

/**
 * Enough for 160 random bits: unlike a password, they cannot be guessed. It does not depend on
 * AUTH_SECRET, so the recovery code is a way in even when the TOTP secret cannot be decrypted.
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalize(code)));
  return Buffer.from(hash).toString("base64");
}

/** The columns of `users` for a recovery code that nobody has seen yet. */
export async function newRecoveryCode(env: Env, userId: string) {
  const code = randomSecret();
  return {
    recoveryCode: await seal(env, "recovery code", userId, code),
    recoveryCodeHash: await hashRecoveryCode(code),
  };
}
