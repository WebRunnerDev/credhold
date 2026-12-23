// This package is the only one that may talk to the vault encryption SDK (ADR 0001). The server must
// never import it, because the server decrypts nothing: the web build fails if it does
// (apps/web/build/forbid-crypto-in-server.ts).
import { loadSdk } from "./sdk";

/** Decrypts one encrypted string (`<type>.<data>`) with the raw bytes of its key. */
export async function decryptString(encrypted: string, key: Uint8Array): Promise<string> {
  const { PureCrypto } = await loadSdk();
  return PureCrypto.symmetric_decrypt_string(encrypted, key);
}
