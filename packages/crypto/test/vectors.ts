import { readdirSync, readFileSync } from "node:fs";
import type { AccountToOpen, EncryptedFolder, EncryptedRecord, Kdf } from "../src/index";
import { KdfType } from "../src/index";

type Pair<T> = { encrypted: T; decrypted: Record<string, unknown> };
type SdkKdf = {
  pBKDF2?: { iterations: number };
  argon2id?: { iterations: number; memory: number; parallelism: number };
};

/** An account of the SDK repository, in the terms of our interface. */
export interface Vector {
  name: string;
  account: AccountToOpen;
  masterPasswordHash?: string;
  /** Raw keys of the account and its records, none of which may show up in our results. */
  rawKeys: string[];
  records: Pair<EncryptedRecord>[];
  folders: Pair<EncryptedFolder>[];
}

const folder = new URL("../test-vectors/", import.meta.url);

function toKdf({ pBKDF2, argon2id }: SdkKdf): Kdf {
  if (argon2id) return { kdfType: KdfType.Argon2id, ...argon2id };
  if (pBKDF2) return { kdfType: KdfType.Pbkdf2, ...pBKDF2 };
  throw new Error("Unknown KDF in the vector");
}

function load(name: string): Vector {
  const file = JSON.parse(readFileSync(new URL(`${name}.json`, folder), "utf8"));
  const { V1, V2 } = file.account.accountCryptographicState;
  const { password, master_password_unlock: unlock } = file.unlockMethods.find(
    (method: object) => "masterPasswordUnlock" in method,
  ).masterPasswordUnlock;
  return {
    name,
    account: {
      userId: file.account.userId,
      masterPassword: password,
      masterPasswordUnlock: { ...unlock, kdf: toKdf(unlock.kdf) },
      accountKeys: V2
        ? {
            publicKeyEncryptionKeyPair: {
              wrappedPrivateKey: V2.private_key,
              signedPublicKey: V2.signed_public_key,
            },
            signatureKeyPair: { wrappedSigningKey: V2.signing_key },
            securityState: { securityState: V2.security_state },
          }
        : { publicKeyEncryptionKeyPair: { wrappedPrivateKey: V1.private_key } },
    },
    masterPasswordHash: file.masterPasswordAuthenticationHash,
    rawKeys: [
      file.rawCryptographicState.userKey,
      file.rawCryptographicState.privateKey,
      ...file.vault.ciphers.map((pair: Pair<EncryptedRecord>) => pair.decrypted.key),
    ].filter(Boolean),
    records: file.vault.ciphers,
    folders: file.vault.folders,
  };
}

export const vectors = readdirSync(folder)
  .filter((file) => file.endsWith(".json"))
  .map((file) => load(file.replace(".json", "")));

export function vector(name: string): Vector {
  const found = vectors.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No vector ${name}`);
  return found;
}

/** Changes one character of an encrypted value, like a flipped bit in storage. */
export function damage(encrypted: unknown): string {
  return String(encrypted).replace(/\|(.)/, (_, first) => (first === "A" ? "|B" : "|A"));
}
