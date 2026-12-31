import type { OpenAccount } from "@credhold/crypto";
import { VaultClientError } from "./errors";
import type { EncryptedVault } from "./server";

/** The part of a sync that holds the wrapped keys. */
export type AccountSource = Pick<EncryptedVault, "profile" | "userDecryption">;

export async function openAccount(
  { profile, userDecryption }: AccountSource,
  masterPassword: string,
): Promise<OpenAccount> {
  const { crypto, WrongMasterPasswordError, UnreadableDataError } = await loadCrypto();
  return crypto
    .openAccount({
      userId: profile.id,
      masterPassword,
      masterPasswordUnlock: userDecryption.masterPasswordUnlock,
      accountKeys: profile.accountKeys,
    })
    .catch((cause) => {
      if (cause instanceof WrongMasterPasswordError) {
        throw new VaultClientError("wrong-master-password", "Wrong master password", { cause });
      }
      if (cause instanceof UnreadableDataError) {
        throw new VaultClientError("unreadable-account", cause.message, { cause });
      }
      throw cause;
    });
}

/** The crypto package with its WASM, about 9 MB: loaded on the first use, and then kept. */
export async function loadCrypto() {
  try {
    const { loadCrypto: load, ...errors } = await import("@credhold/crypto");
    return { ...errors, crypto: await load() };
  } catch (cause) {
    throw new VaultClientError("crypto-not-loaded", "The encryption could not be loaded", {
      cause,
    });
  }
}
