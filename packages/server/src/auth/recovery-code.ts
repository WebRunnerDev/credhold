import { seal } from "./sealed";
import { hashToken } from "./token-hash";
import { randomSecret } from "./totp";

/** Clients show the code in groups of four, and some send it in lowercase. */
const normalize = (code: string) => code.replace(/\s/g, "").toUpperCase();

/**
 * It does not depend on AUTH_SECRET, so the recovery code is a way in even when the TOTP secret
 * cannot be decrypted.
 */
export const hashRecoveryCode = (code: string): Promise<string> => hashToken(normalize(code));

/** The columns of `users` for a recovery code that nobody has seen yet. */
export async function newRecoveryCode(env: Env, userId: string) {
  const code = randomSecret();
  return {
    recoveryCode: await seal(env, "recovery code", userId, code),
    recoveryCodeHash: await hashRecoveryCode(code),
  };
}
