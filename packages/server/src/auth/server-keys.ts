declare global {
  interface Env {
    /** Every key of the server comes from it: see README.md. A Worker secret, never in D1. */
    AUTH_SECRET?: string;
  }
}

const MIN_LENGTH = 32;

const SIGNING = { name: "HMAC", hash: "SHA-256", length: 256 };
const SEALING = { name: "AES-GCM", length: 256 };

/**
 * What the keys are for. A changed name makes everything signed with that key invalid, and everything
 * sealed with it unreadable.
 */
const ALGORITHMS = {
  "session token": SIGNING,
  "user verification token": SIGNING,
  "attempt limit": SIGNING,
  "TOTP secret": SEALING,
  "recovery code": SEALING,
  "API key": SEALING,
};

type Purpose = keyof typeof ALGORITHMS;

/**
 * A key of its own for each purpose. Throws if the secret is not good enough: the server must
 * not work with a key that can be guessed.
 */
export async function serverKey({ AUTH_SECRET }: Env, purpose: Purpose): Promise<CryptoKey> {
  if (!AUTH_SECRET || AUTH_SECRET.length < MIN_LENGTH) {
    throw new Error(
      `AUTH_SECRET is missing or shorter than ${MIN_LENGTH} characters, so nobody can sign in or register. ` +
        'Set it as "The server secret" in README.md says.',
    );
  }
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", encoder.encode(AUTH_SECRET), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(purpose) },
    secret,
    ALGORITHMS[purpose],
    false,
    ALGORITHMS[purpose] === SIGNING ? ["sign", "verify"] : ["encrypt", "decrypt"],
  );
}
