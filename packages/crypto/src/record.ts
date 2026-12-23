import type * as SdkTypes from "@bitwarden/sdk-internal";
import { UnreadableDataError } from "./errors";
import {
  type EncryptedFolder,
  type EncryptedRecord,
  FOLDER,
  FOLDER_METADATA,
  type Folder,
  METADATA,
  RECORD,
  REWRITTEN,
  type VaultRecord,
} from "./record-shape";
import type { Client, Sdk } from "./sdk";
import {
  assertComplete,
  assertKnownFields,
  canonical,
  contentOf,
  type Json,
  mapValues,
  pick,
  restoreOtherFields,
  withOtherFields,
} from "./walk";

interface Vault {
  sdk: Sdk;
  client: Client;
}

// The SDK insists on these, and the result does not depend on them. It is given no real ones, so that
// what the server decides about a record is only ever carried.
const IRRELEVANT = {
  collectionIds: [],
  organizationUseTotp: false,
  edit: true,
  viewPassword: true,
  creationDate: new Date(0).toISOString(),
  revisionDate: new Date(0).toISOString(),
};

export async function decryptRecord(
  vault: Vault,
  encrypted: EncryptedRecord,
): Promise<VaultRecord> {
  if (encrypted.organizationId) throw new Error("Records of an organization are not supported yet");
  const metadata = pick(encrypted, METADATA);
  const favorite = encrypted.favorite === true;
  const reprompt = encrypted.reprompt ?? 0;
  const content = contentOf(encrypted, RECORD);

  const view = (await unreadableIfFails(() =>
    vault.client
      .vault()
      .ciphers()
      .decrypt({
        ...IRRELEVANT,
        ...rename(content, "keyFingerprint", "fingerprint"),
        ...{ type: encrypted.type, key: encrypted.key, data: encrypted.data, favorite, reprompt },
      } as unknown as SdkTypes.Cipher),
  )) as unknown as Json;
  const decrypted = rename(view, "fingerprint", "keyFingerprint");
  if (!isSealed(encrypted)) {
    const key = await recordKey(vault, encrypted.key);
    assertComplete(content, decrypted, RECORD, (text) => isReadable(vault, text, key));
  }

  const record = { ...metadata, favorite, reprompt, ...canonical(contentOf(decrypted, RECORD)) };
  return withOtherFields(record, encrypted, RECORD, [...METADATA, ...REWRITTEN]) as Json as never;
}

export async function encryptRecord(vault: Vault, record: VaultRecord): Promise<EncryptedRecord> {
  const { otherFields } = record;
  if (otherFields?.organizationId) {
    throw new Error("Records of an organization are not supported yet");
  }
  assertKnownFields(record, RECORD, METADATA);
  const key = record.key && toBase64(await recordKey(vault, record.key));

  const { cipher, encryptedFor, encryptedByKeyId } = await vault.client
    .vault()
    .ciphers()
    .encrypt({
      ...IRRELEVANT,
      ...rename(contentOf(record as unknown as Json, RECORD), "keyFingerprint", "fingerprint"),
      ...{ type: record.type, key, favorite: record.favorite, reprompt: record.reprompt },
    } as unknown as SdkTypes.CipherView);
  const encrypted = rename(cipher as unknown as Json, "fingerprint", "keyFingerprint");

  // The SDK gives a record without its own key a new one. What we carry was encrypted with the user
  // key instead, and every client would now try the new key on it.
  const carry = record.key ? (value: unknown) => value : await reencryptor(vault, cipher.key);
  const result = {
    ...pick(record as unknown as Json, METADATA),
    key: cipher.key,
    ...contentOf(encrypted, RECORD),
    ...pick(encrypted, ["data"]),
    ...pick({ encryptedFor, encryptedByKeyId }, ["encryptedFor", "encryptedByKeyId"]),
  };
  return restoreOtherFields(result, record as unknown as Json, RECORD, carry) as EncryptedRecord;
}

export async function decryptFolder(vault: Vault, encrypted: EncryptedFolder): Promise<Folder> {
  const { name } = await unreadableIfFails(async () =>
    vault.client
      .vault()
      .folders()
      .decrypt({
        id: undefined,
        name: encrypted.name as SdkTypes.EncString,
        revisionDate: IRRELEVANT.revisionDate,
      }),
  );
  // The SDK reports a damaged name as an empty one.
  const userKey = await recordKey(vault, undefined);
  assertComplete(encrypted, { name }, FOLDER, (text) => isReadable(vault, text, userKey));
  const folder = { ...pick(encrypted, FOLDER_METADATA), name };
  return withOtherFields(folder, encrypted, FOLDER, FOLDER_METADATA) as Json as never;
}

export function encryptFolder(vault: Vault, folder: Folder): EncryptedFolder {
  assertKnownFields(folder, FOLDER, FOLDER_METADATA);
  const { name } = vault.client
    .vault()
    .folders()
    .encrypt({ id: undefined, name: folder.name, revisionDate: IRRELEVANT.revisionDate });
  const plain = folder as unknown as Json;
  return { ...folder.otherFields, ...pick(plain, FOLDER_METADATA), name };
}

/** Whether the content of the record is one sealed string, as in the personal vault of a v2 account. */
function isSealed({ data }: EncryptedRecord) {
  return typeof data === "string" && data.includes('"format_version"');
}

async function unreadableIfFails<T>(decrypt: () => Promise<T>): Promise<T> {
  try {
    return await decrypt();
  } catch (error) {
    throw new UnreadableDataError("The data cannot be decrypted", { cause: error });
  }
}

// Below, raw keys: the SDK hands out no others. They never leave this file.

/** The raw key that the fields of a record are encrypted with: its own or, without one, the user key. */
async function recordKey({ sdk, client }: Vault, wrapped: unknown): Promise<Uint8Array> {
  const userKey = fromBase64(await client.crypto().get_user_encryption_key());
  if (!wrapped) return userKey;
  return unreadableIfFails(async () =>
    sdk.PureCrypto.unwrap_symmetric_key(String(wrapped), userKey),
  );
}

function isReadable({ sdk }: Vault, text: string, key: Uint8Array) {
  try {
    sdk.PureCrypto.symmetric_decrypt_string(text, key);
    return true;
  } catch {
    return false;
  }
}

/** Moves the encrypted strings inside a value from the user key to the given wrapped key. */
async function reencryptor(vault: Vault, wrappedKey: unknown) {
  const { PureCrypto } = vault.sdk;
  const from = await recordKey(vault, undefined);
  const to = await recordKey(vault, wrappedKey);
  const move = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(move);
    if (value && typeof value === "object") return mapValues(value as Json, move);
    if (typeof value !== "string" || !/^\d\.[\w+/=|]+$/.test(value)) return value;
    let bytes: Uint8Array;
    try {
      bytes = PureCrypto.symmetric_decrypt_bytes(value, from);
    } catch {
      return value; // Not encrypted after all, or already unreadable.
    }
    return PureCrypto.symmetric_encrypt_bytes(bytes, to);
  };
  return move;
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** Renames a field of the SSH key, the only one the SDK and the protocol call differently. */
function rename(content: Json, from: string, to: string): Json {
  const sshKey = content.sshKey as Json | undefined;
  if (!sshKey) return content;
  const { [from]: value, ...rest } = sshKey;
  return { ...content, sshKey: { ...rest, [to]: value } };
}
