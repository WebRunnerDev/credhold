import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AccountToOpen, type Kdf, KdfType } from "@credhold/crypto";

// The accounts that the SDK repository publishes for its tests (test-vectors/users), read from the
// checkout of the suite. Everything in them is public, the passwords included.

interface VectorKdf {
  pBKDF2?: { iterations: number };
  argon2id?: { iterations: number; memory: number; parallelism: number };
}

type Item = { id: string; encrypted: Record<string, unknown> };

export interface VectorFile {
  name: string;
  account: {
    userId: string;
    securityVersion?: number;
    accountCryptographicState: {
      V1?: { private_key: string };
      V2?: Record<"private_key" | "signed_public_key" | "signing_key" | "security_state", string>;
    };
  };
  unlockMethods: {
    masterPasswordUnlock?: {
      password: string;
      master_password_unlock: {
        kdf: VectorKdf;
        salt: string;
        masterKeyWrappedUserKey: string;
        containedKeyId?: string | null;
      };
    };
  }[];
  rawCryptographicState: { publicKey: string; verifyingKey?: string | null };
  vault: { ciphers: Item[]; folders: Item[]; sends?: Item[] };
}

export interface Vector {
  name: string;
  /** None for an account without a master password, which the live tests cannot sign in to. */
  account?: AccountToOpen;
  vault: VectorFile["vault"];
}

function toKdf({ pBKDF2, argon2id }: VectorKdf): Kdf {
  if (argon2id) return { kdfType: KdfType.Argon2id, ...argon2id };
  if (pBKDF2) return { kdfType: KdfType.Pbkdf2, ...pBKDF2 };
  throw new Error("Unknown KDF in the test vector");
}

/** The name of the algorithm in a COSE key: entry 3 of the map, right after the 16-byte key id. */
export function signatureAlgorithm(verifyingKey: string): string {
  const bytes = Buffer.from(verifyingKey, "base64");
  const entry = bytes.subarray(21, 24).toString("hex");
  if (entry === "03382f") return "mldsa44"; // 3: -48
  if (entry.startsWith("0327")) return "ed25519"; // 3: -8
  throw new Error("Unknown signature algorithm in the test vector");
}

function toAccountKeys({ account, rawCryptographicState }: VectorFile) {
  const { publicKey, verifyingKey } = rawCryptographicState;
  const { V1, V2 } = account.accountCryptographicState;
  if (V1) return { publicKeyEncryptionKeyPair: { wrappedPrivateKey: V1.private_key, publicKey } };
  if (!V2 || !verifyingKey) throw new Error("The keys in the test vector are incomplete");
  return {
    publicKeyEncryptionKeyPair: {
      wrappedPrivateKey: V2.private_key,
      publicKey,
      signedPublicKey: V2.signed_public_key,
    },
    signatureKeyPair: {
      signatureAlgorithm: signatureAlgorithm(verifyingKey),
      wrappedSigningKey: V2.signing_key,
      verifyingKey,
    },
    securityState: {
      securityState: V2.security_state,
      securityVersion: account.securityVersion ?? 2,
    },
  };
}

export function parseVector(file: VectorFile): Vector {
  const method = file.unlockMethods.find((candidate) => candidate.masterPasswordUnlock);
  const { name, vault } = file;
  if (!method?.masterPasswordUnlock) return { name, vault };
  const { password, master_password_unlock: unlock } = method.masterPasswordUnlock;
  return {
    name,
    vault,
    account: {
      userId: file.account.userId,
      masterPassword: password,
      masterPasswordUnlock: { ...unlock, kdf: toKdf(unlock.kdf) },
      accountKeys: toAccountKeys(file),
    },
  };
}

export function readVectors(folder: string): Vector[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => parseVector(JSON.parse(readFileSync(join(folder, file), "utf8"))));
}
