import { timingSafeEqual } from "node:crypto";

/** What new hashes are made with (ADR 0003). Workers refuses more iterations; local runs do not. */
const ALGORITHM = "PBKDF2-SHA512";
const ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

/** The columns of `users` that hold the server's hash. The hash and the salt are in Base64. */
export interface PasswordHash {
  passwordHash: string;
  passwordSalt: string;
  passwordHashAlgorithm: string;
  passwordHashIterations: number;
}

/** What the client sends as the password is itself a hash of the master password. */
async function derive(clientHash: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(clientHash),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt, iterations },
    key,
    HASH_BITS,
  );
}

export async function hashPassword(clientHash: string): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return {
    passwordHash: Buffer.from(await derive(clientHash, salt, ITERATIONS)).toString("base64"),
    passwordSalt: Buffer.from(salt).toString("base64"),
    passwordHashAlgorithm: ALGORITHM,
    passwordHashIterations: ITERATIONS,
  };
}

/** Checks against the hash with the parameters stored next to it. */
export async function verifyPassword(clientHash: string, stored: PasswordHash): Promise<boolean> {
  if (stored.passwordHashAlgorithm !== ALGORITHM) {
    throw new Error(`Unknown password hash algorithm: ${stored.passwordHashAlgorithm}`);
  }
  const salt = new Uint8Array(Buffer.from(stored.passwordSalt, "base64"));
  const actual = Buffer.from(await derive(clientHash, salt, stored.passwordHashIterations));
  const expected = Buffer.from(stored.passwordHash, "base64");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Of a hash that `verifyPassword` took, so its algorithm is the current one. */
export const isOutdated = (stored: PasswordHash) => stored.passwordHashIterations !== ITERATIONS;
