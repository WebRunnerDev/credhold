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

/** Hashes what the client sends as the password, which is itself a hash of the master password. */
export async function hashPassword(clientHash: string): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(clientHash),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt, iterations: ITERATIONS },
    key,
    HASH_BITS,
  );
  return {
    passwordHash: Buffer.from(hash).toString("base64"),
    passwordSalt: Buffer.from(salt).toString("base64"),
    passwordHashAlgorithm: ALGORITHM,
    passwordHashIterations: ITERATIONS,
  };
}
