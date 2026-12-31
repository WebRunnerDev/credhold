import type { AccountToOpen, Crypto, Registration } from "@credhold/crypto";
import type { Vector } from "./vectors";

/** The email of a test account. The accounts of one run share a tag. */
export const emailFor = (tag: string, vector: string) => `sdk-tests-${tag}-${vector}@example.com`;

/**
 * The registration of a test account under another email. The email is the salt of the password hash
 * and of the wrapped user key, so both are made anew; the keys and the encrypted vault stay.
 */
export async function registrationFor(
  crypto: Crypto,
  account: AccountToOpen,
  email: string,
): Promise<Registration> {
  const { masterPassword, masterPasswordUnlock, accountKeys } = account;
  const { kdf } = masterPasswordUnlock;
  const opened = await crypto.openAccount(account);
  try {
    // A change of the KDF to the same KDF, with the new salt given as the current one.
    const { authenticationData, unlockData } = await opened.changeKdf({
      masterPassword,
      current: { kdf, salt: email },
      kdf,
    });
    return {
      email,
      masterPasswordAuthentication: authenticationData,
      masterPasswordUnlock: unlockData,
      accountKeys,
    };
  } finally {
    await opened.lock();
  }
}

/** The import request of the protocol (`POST /api/ciphers/import`) for the vault of a test account. */
export function importRequest({ ciphers, folders }: Vector["vault"]) {
  const folderIds = folders.map(({ id }) => id);
  return {
    // An import takes no attachments, and gives every record an id of its own.
    ciphers: ciphers.map(({ encrypted: { id, attachments, folderId, ...record } }) => record),
    folders: folders.map(({ encrypted: { name } }) => ({ name })),
    folderRelationships: ciphers.flatMap(({ encrypted: { folderId } }, key) => {
      const value = folderIds.indexOf(String(folderId));
      return value < 0 ? [] : [{ key, value }];
    }),
  };
}

/** What of the vault an import cannot carry. */
export function leftOut({ ciphers, sends = [] }: Vector["vault"]): string {
  const attachments = ciphers.flatMap(({ encrypted }) => encrypted.attachments ?? []).length;
  const parts = [
    attachments && `${attachments} attachment(s)`,
    sends.length && `${sends.length} Send(s)`,
  ];
  return parts.filter(Boolean).join(", ");
}
