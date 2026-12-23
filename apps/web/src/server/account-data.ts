import { z } from "zod";
import { inEitherCase } from "./protocol";

// What the server keeps of an account as the client sent it. The objects are loose: a field that we
// do not know is stored and goes back to the client. Everything in them is opaque to the server
// except the KDF and whether the keys are complete.

const looseObject = <Shape extends z.ZodRawShape>(shape: Shape) =>
  inEitherCase(z.looseObject(shape));

/** Kept exactly as sent, so only checked for not being blank. */
const opaque = z.string().regex(/\S/);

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

type Kdf = z.infer<typeof kdf>;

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
  containedKeyId: z.string().nullish(),
});

export type MasterPasswordUnlock = z.infer<typeof masterPasswordUnlock>;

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

/** The keys of a v1 account, as the phones register it: the same pair under other names. */
export const userAsymmetricKeys = looseObject({
  encryptedPrivateKey: opaque,
  publicKey: opaque,
}).transform(
  ({ encryptedPrivateKey, ...pair }): AccountKeys => ({
    publicKeyEncryptionKeyPair: { ...pair, wrappedPrivateKey: encryptedPrivateKey },
  }),
);
