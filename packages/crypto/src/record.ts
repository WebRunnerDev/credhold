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
  SECTIONS,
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

interface OpenSdk {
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
  openSdk: OpenSdk,
  encrypted: EncryptedRecord,
): Promise<VaultRecord> {
  if (encrypted.organizationId) throw new Error("Records of an organization are not supported yet");
  const metadata = pick(encrypted, METADATA);
  const favorite = encrypted.favorite === true;
  const reprompt = encrypted.reprompt ?? 0;
  const content = contentOf(encrypted, RECORD);

  const view = (await unreadableIfFails(() =>
    openSdk.client
      .vault()
      .ciphers()
      .decrypt({
        ...IRRELEVANT,
        ...rename(content, "keyFingerprint", "fingerprint"),
        ...{ type: encrypted.type, key: encrypted.key, data: encrypted.data, favorite, reprompt },
      } as unknown as SdkTypes.Cipher),
  )) as unknown as Json;
  let decrypted = rename(view, "fingerprint", "keyFingerprint");
  if (!isSealed(encrypted)) {
    decrypted = withEmptyUris(decrypted, content);
    const key = await recordKey(openSdk, encrypted.key);
    assertComplete(content, decrypted, RECORD, (text) => isReadable(openSdk, text, key));
  }

  const record = { ...metadata, favorite, reprompt, ...canonical(contentOf(decrypted, RECORD)) };
  return withOtherFields(record, encrypted, RECORD, [...METADATA, ...REWRITTEN]) as Json as never;
}

export interface EncryptOptions {
  /** For a copy of a record, whose key stays the key of that one alone. */
  hasNewKey?: boolean;
}

export async function encryptRecord(
  openSdk: OpenSdk,
  record: VaultRecord,
  { hasNewKey = false }: EncryptOptions = {},
): Promise<EncryptedRecord> {
  const { otherFields } = record;
  if (otherFields?.organizationId) {
    throw new Error("Records of an organization are not supported yet");
  }
  assertKnownFields(record, RECORD, METADATA);
  const isKept = Boolean(record.key) && !hasNewKey;
  const key = isKept ? toBase64(await recordKey(openSdk, record.key)) : undefined;

  const content = contentOf(record as unknown as Json, RECORD);

  const { cipher, encryptedFor, encryptedByKeyId } = await openSdk.client
    .vault()
    .ciphers()
    .encrypt({
      ...IRRELEVANT,
      ...rename(content, "keyFingerprint", "fingerprint"),
      ...{ type: record.type, key, favorite: record.favorite, reprompt: record.reprompt },
    } as unknown as SdkTypes.CipherView)
    .catch((error) => {
      if (error?.name === "EncryptError") assertOnlyItsSection(record.type, content);
      throw withoutValue(error, "record");
    });
  if (isSealed(cipher as unknown as EncryptedRecord)) assertOnlyItsSection(record.type, content);
  const encrypted = rename(cipher as unknown as Json, "fingerprint", "keyFingerprint");

  // The SDK gives a record without a key a new one. What we carry was encrypted with the key before or
  // with the user key, and every client would now try the new key on it.
  const carry = isKept
    ? (value: unknown) => value
    : await reencryptor(openSdk, record.key, cipher.key);
  const result = {
    ...pick(record as unknown as Json, METADATA),
    key: cipher.key,
    ...contentOf(encrypted, RECORD),
    ...pick(encrypted, ["data"]),
    ...pick({ encryptedFor, encryptedByKeyId }, ["encryptedFor", "encryptedByKeyId"]),
  };
  return restoreOtherFields(result, record as unknown as Json, RECORD, carry) as EncryptedRecord;
}

export async function decryptFolder(openSdk: OpenSdk, encrypted: EncryptedFolder): Promise<Folder> {
  const { name } = await unreadableIfFails(async () =>
    openSdk.client
      .vault()
      .folders()
      .decrypt({
        id: undefined,
        name: encrypted.name as SdkTypes.EncString,
        revisionDate: IRRELEVANT.revisionDate,
      }),
  );
  // The SDK reports a damaged name as an empty one.
  const userKey = await recordKey(openSdk, undefined);
  assertComplete(encrypted, { name }, FOLDER, (text) => isReadable(openSdk, text, userKey));
  const folder = { ...pick(encrypted, FOLDER_METADATA), name };
  return withOtherFields(folder, encrypted, FOLDER, FOLDER_METADATA) as Json as never;
}

export function encryptFolder(openSdk: OpenSdk, folder: Folder): EncryptedFolder {
  assertKnownFields(folder, FOLDER, FOLDER_METADATA);
  const plain = folder as unknown as Json;
  try {
    const { name } = openSdk.client
      .vault()
      .folders()
      .encrypt({ id: undefined, name: folder.name, revisionDate: IRRELEVANT.revisionDate });
    return { ...folder.otherFields, ...pick(plain, FOLDER_METADATA), name };
  } catch (error) {
    throw withoutValue(error, "folder");
  }
}

/** Replaces the SDK's error about a bad value: its message repeats the value, which may be a secret. */
function withoutValue(error: unknown, what: string) {
  if ((error as Error | undefined)?.name !== "SdkConversionError") return error;
  return new TypeError(`The ${what} has a value of the wrong type or out of range`);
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
async function recordKey({ sdk, client }: OpenSdk, wrapped: unknown): Promise<Uint8Array> {
  const userKey = fromBase64(await client.crypto().get_user_encryption_key());
  if (!wrapped) return userKey;
  return unreadableIfFails(async () =>
    sdk.PureCrypto.unwrap_symmetric_key(String(wrapped), userKey),
  );
}

/** The first record with one of these keys, given wrapped. Every wrapping of a key looks different. */
export async function findByKey(
  openSdk: OpenSdk,
  records: EncryptedRecord[],
  wrappedKeys: string[],
): Promise<EncryptedRecord | undefined> {
  const unwrap = async (wrapped: unknown) =>
    wrapped ? toBase64(await recordKey(openSdk, wrapped).catch(() => new Uint8Array())) : "";
  const wanted = new Set(await Promise.all(wrappedKeys.map(unwrap)));
  for (const record of records) {
    const key = await unwrap(record.key);
    if (key && wanted.has(key)) return record;
  }
  return undefined;
}

function isReadable({ sdk }: OpenSdk, text: string, key: Uint8Array) {
  try {
    sdk.PureCrypto.symmetric_decrypt_string(text, key);
    return true;
  } catch {
    return false;
  }
}

/** Moves the encrypted strings inside a value between two wrapped keys. No first one: the user key. */
async function reencryptor(openSdk: OpenSdk, before: unknown, after: unknown) {
  const { PureCrypto } = openSdk.sdk;
  const from = await recordKey(openSdk, before);
  const to = await recordKey(openSdk, after);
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

/** The sealed format holds the section of the record's type and no other; the SDK drops the rest. */
function assertOnlyItsSection(type: VaultRecord["type"], content: Json) {
  const own = SECTIONS[type];
  if (!content[own]) throw new TypeError(`The record has no section of its type: ${own}`);
  const others = Object.values(SECTIONS).filter((section) => section !== own && content[section]);
  if (others.length > 0) {
    throw new TypeError(`The record has sections of another type: ${others.join(", ")}`);
  }
}

/**
 * Puts back the login addresses that are not filled in. The SDK checks every address against its
 * checksum and leaves these out with the ones that fail, which stay out here.
 */
function withEmptyUris(decrypted: Json, encrypted: Json): Json {
  const login = decrypted.login as Json | undefined;
  const before = (encrypted.login as Json | undefined)?.uris as Json[] | undefined;
  if (!login || !before) return decrypted;
  const isEmpty = ({ uri, uriChecksum }: Json) => uri === undefined && uriChecksum === undefined;
  const after = [...((login.uris ?? []) as Json[])];
  if (after.length !== before.filter((item) => !isEmpty(item)).length) return decrypted;
  const uris = before.map((item) => (isEmpty(item) ? item : after.shift()));
  return { ...decrypted, login: { ...login, uris } };
}

/** Renames a field of the SSH key, the only one the SDK and the protocol call differently. */
function rename(content: Json, from: string, to: string): Json {
  const sshKey = content.sshKey as Json | undefined;
  if (!sshKey) return content;
  const { [from]: value, ...rest } = sshKey;
  return { ...content, sshKey: { ...rest, [to]: value } };
}
