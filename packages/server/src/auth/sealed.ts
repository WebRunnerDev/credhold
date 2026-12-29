import { serverKey } from "./server-keys";

// What the server must be able to read, but nobody who has only a copy of the database: the key comes
// from AUTH_SECRET, which is not in D1 (ADR 0005 tells why a copy may leak).

type Sealed = "TOTP secret" | "recovery code" | "API key";

const IV_BYTES = 12;

/** Only opens for the same user, so that a value moved to another row is of no use there. */
const algorithm = (iv: Uint8Array<ArrayBuffer>, userId: string) => ({
  name: "AES-GCM",
  iv,
  additionalData: new TextEncoder().encode(userId),
});

/** In Base64: random bytes, and then the text encrypted with them. */
export async function seal(env: Env, what: Sealed, userId: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt(
    algorithm(iv, userId),
    await serverKey(env, what),
    new TextEncoder().encode(text),
  );
  return Buffer.concat([iv, new Uint8Array(encrypted)]).toString("base64");
}

export async function unseal(
  env: Env,
  what: Sealed,
  userId: string,
  sealed: string,
): Promise<string> {
  const bytes = new Uint8Array(Buffer.from(sealed, "base64"));
  const key = await serverKey(env, what);
  try {
    const iv = bytes.slice(0, IV_BYTES);
    const text = await crypto.subtle.decrypt(algorithm(iv, userId), key, bytes.slice(IV_BYTES));
    return new TextDecoder().decode(text);
  } catch {
    throw new Error(
      `Cannot decrypt the ${what} of a user. If AUTH_SECRET has been changed, ` +
        'see "The server secret" in README.md.',
    );
  }
}
