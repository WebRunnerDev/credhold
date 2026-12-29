/**
 * In Base64, for a random string of ours that is to be recognized and never read again. A plain
 * SHA-256 is enough for it: unlike a password, 160 random bits cannot be guessed.
 */
export async function hashToken(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(hash).toString("base64");
}
