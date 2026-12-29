import { z } from "zod";
import { inEitherCase, looseObject } from "../http/field-names";

// What the server keeps of an account as the client sent it. The objects are loose: a field that we
// do not know is stored and goes back to the client. Everything in them is opaque to the server
// except the KDF and whether the keys are complete.

/** Kept exactly as sent, so only checked for not being blank. */
export const opaque = z.string().regex(/\S/);

/** Trimmed and in lowercase, as the clients turn it into the salt. */
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(256)
  .regex(/^[^\s@]+@[^\s@]+$/, "Not an email address");

export const name = z.string().max(50);

export const passwordHint = z.string().trim().max(50);

/** The id of a user key, as the SDK writes it. Clients cannot open an account with any other. */
export const keyId = z.string().regex(/^[0-9a-f]{32}$/);

// Nothing weaker than Vaultwarden takes, and nothing slower than the official server does.
const kdf = inEitherCase(
  z.discriminatedUnion("kdfType", [
    z.looseObject({ kdfType: z.literal(0), iterations: z.int().min(600_000).max(2_000_000) }),
    z.looseObject({
      kdfType: z.literal(1),
      iterations: z.int().min(1).max(10),
      memory: z.int().min(15).max(1024),
      parallelism: z.int().min(1).max(16),
    }),
  ]),
);

export type Kdf = z.infer<typeof kdf>;

export const sameKdf = (a: Kdf, b: Kdf) =>
  a.kdfType === b.kdfType &&
  a.iterations === b.iterations &&
  (a.memory ?? null) === (b.memory ?? null) &&
  (a.parallelism ?? null) === (b.parallelism ?? null);

export const masterPasswordAuthentication = looseObject({
  kdf,
  salt: z.string(),
  masterPasswordAuthenticationHash: opaque,
});

export const masterPasswordUnlock = looseObject({
  kdf,
  salt: z.string(),
  masterKeyWrappedUserKey: opaque,
  /** The id of the user key. Clients expect it back at sign-in. */
  containedKeyId: keyId.nullish(),
});

export type MasterPasswordUnlock = z.infer<typeof masterPasswordUnlock>;

/**
 * What is wrong with the two together, if anything. Clients derive both from one password, and
 * sign-in gives them only one KDF and salt.
 */
export function findMismatch(
  authentication: z.infer<typeof masterPasswordAuthentication>,
  unlock: MasterPasswordUnlock,
  accountEmail: string,
): string | undefined {
  if (!sameKdf(authentication.kdf, unlock.kdf)) {
    return "The KDF of the password hash and of the user key must be the same";
  }
  if (authentication.salt !== accountEmail || unlock.salt !== accountEmail) {
    return "The salt must be the email";
  }
}

export const accountKeys = looseObject({
  publicKeyEncryptionKeyPair: looseObject({
    wrappedPrivateKey: opaque,
    publicKey: opaque,
    signedPublicKey: opaque.nullish(),
  }),
  signatureKeyPair: looseObject({
    signatureAlgorithm: opaque,
    wrappedSigningKey: opaque,
    verifyingKey: opaque,
  }).nullish(),
  securityState: looseObject({ securityState: opaque, securityVersion: z.int() }).nullish(),
})
  // Only a v2 account has these three, and no client can open one that lacks any of them.
  .refine(
    ({ publicKeyEncryptionKeyPair: { signedPublicKey }, signatureKeyPair, securityState }) =>
      !signedPublicKey === !signatureKeyPair && !signatureKeyPair === !securityState,
    "The keys of a v2 account are incomplete",
  );

export type AccountKeys = z.infer<typeof accountKeys>;

/** The v1 and the v2 user key of an account that has become v2, each wrapped with the other. */
export const v2UpgradeToken = looseObject({ wrappedUserKey1: opaque, wrappedUserKey2: opaque });

export type V2UpgradeToken = z.infer<typeof v2UpgradeToken>;

/** The keys of a v1 account, as the phones register it: the same pair under other names. */
export const userAsymmetricKeys = looseObject({
  encryptedPrivateKey: opaque,
  publicKey: opaque,
}).transform(
  ({ encryptedPrivateKey, ...pair }): AccountKeys => ({
    publicKeyEncryptionKeyPair: { ...pair, wrappedPrivateKey: encryptedPrivateKey },
  }),
);

/** The KDF in the shape of every answer: all four fields that clients know, and no others. */
export const kdfAnswer = ({ kdfType, iterations, memory, parallelism }: Kdf) => ({
  kdfType,
  iterations,
  memory: memory ?? null,
  parallelism: parallelism ?? null,
});

/** The other keys of an account, v1 or v2, as clients expect them back. */
export const accountKeysAnswer = (keys: AccountKeys) => ({
  ...keys,
  publicKeyEncryptionKeyPair: {
    ...keys.publicKeyEncryptionKeyPair,
    signedPublicKey: keys.publicKeyEncryptionKeyPair.signedPublicKey ?? null,
    object: "publicKeyEncryptionKeyPair",
  },
  signatureKeyPair: keys.signatureKeyPair
    ? { ...keys.signatureKeyPair, object: "signatureKeyPair" }
    : null,
  securityState: keys.securityState ?? null,
  object: "privateKeys",
});

/** What a client needs to unlock the vault with the master password. */
export const userDecryptionAnswer = ({
  masterPasswordUnlock: unlock,
  v2UpgradeToken: upgradeToken,
}: {
  masterPasswordUnlock: MasterPasswordUnlock;
  v2UpgradeToken: V2UpgradeToken | null;
}) => ({
  hasMasterPassword: true,
  masterPasswordUnlock: {
    ...unlock,
    kdf: kdfAnswer(unlock.kdf),
    // The same key under the name that clients read first.
    masterKeyEncryptedUserKey: unlock.masterKeyWrappedUserKey,
  },
  // Left out when there is none: the client then reports the id of its key.
  ...(unlock.containedKeyId ? { userKeyId: unlock.containedKeyId } : {}),
  ...(upgradeToken ? { v2UpgradeToken: upgradeToken } : {}),
  object: "userDecryptionOptions",
});
