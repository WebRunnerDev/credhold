import { z } from "zod";
import { inEitherCase, toCamelCase } from "../http/field-names";
import { listOf } from "../http/long-list";
import { folderRequest, readFolderRequest } from "../vault/folder-request";
import { readRotatedRecord, rotatedRecordRequest } from "../vault/record-request";
import {
  accountKeys,
  keyId,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  passwordHint,
  v2UpgradeToken,
} from "./account-data";
import type { KeyRotation, PasswordChange } from "./key-rotation";

// The requests of bitwarden/sdk-internal, crates/bitwarden-user-crypto-management/src/key_rotation.
// They also have lists for Sends, emergency access, account recovery, passkeys and trusted devices.
// Nobody has any of these here, so the lists are not read.

/** Many more than fit in MAX_VAULT_BODY_BYTES, unless they are next to empty. */
const MAX_ITEMS = 20_000;
const A_ROTATION = "A key rotation";

const accountData = inEitherCase(
  z.object({
    ciphers: listOf(inEitherCase(rotatedRecordRequest), MAX_ITEMS, A_ROTATION),
    folders: listOf(inEitherCase(folderRequest.extend({ id: z.guid() })), MAX_ITEMS, A_ROTATION),
  }),
);

/** A v1 key has an id as well, made from the key itself, but not every client sends it. */
const keyIds = { oldUserKeyId: keyId.nullish(), newUserKeyId: keyId.nullish() };

const readVault = (
  { ciphers, folders }: z.infer<typeof accountData>,
  newUserKeyId: string | null | undefined,
) => ({
  records: ciphers.map((record) => readRotatedRecord(record, newUserKeyId)),
  folders: folders.map((folder) => ({ id: folder.id, content: readFolderRequest(folder) })),
});

const MASTER_PASSWORD = 1;

/** Of `rotate-user-keys`: the keys only. */
export const rotationRequest = z.object({
  // Unlike the other request, it is only for accounts that are v2 afterwards.
  wrappedAccountCryptographicState: accountKeys.refine(
    ({ signatureKeyPair }) => signatureKeyPair,
    "The keys of a v2 account are expected",
  ),
  unlockData: inEitherCase(z.object({ v2UpgradeToken: v2UpgradeToken.nullish() })),
  accountData,
  unlockMethodData: inEitherCase(
    z.object({
      unlockMethod: z.literal(MASTER_PASSWORD, "Only a master password can unlock the account"),
      masterPasswordUnlockData: masterPasswordUnlock,
    }),
  ),
  ...keyIds,
});

export const readRotation = (request: z.infer<typeof rotationRequest>): KeyRotation => ({
  accountKeys: request.wrappedAccountCryptographicState,
  unlockData: request.unlockMethodData.masterPasswordUnlockData,
  upgradeToken: request.unlockData.v2UpgradeToken ?? null,
  vault: readVault(request.accountData, request.newUserKeyId),
  oldUserKeyId: request.oldUserKeyId,
  newUserKeyId: request.newUserKeyId,
});

/** The flat object with the new password and the user key, in the shape of the other requests. */
function splitNewPassword(value: unknown) {
  const flat = z.looseObject({}).safeParse(toCamelCase(value)).data ?? {};
  const kdf = {
    kdfType: flat.kdfType,
    iterations: flat.kdfIterations,
    memory: flat.kdfMemory,
    parallelism: flat.kdfParallelism,
  };
  const salt = flat.masterPasswordSalt ?? flat.email;
  return {
    authenticationData: {
      kdf,
      salt,
      masterPasswordAuthenticationHash: flat.masterKeyAuthenticationHash,
    },
    unlockData: {
      kdf,
      salt,
      masterKeyWrappedUserKey: flat.masterKeyEncryptedUserKey,
      containedKeyId: flat.containedKeyId,
    },
    hint: flat.masterPasswordHint,
  };
}

const newPassword = z.preprocess(
  splitNewPassword,
  z.object({
    authenticationData: masterPasswordAuthentication,
    unlockData: masterPasswordUnlock,
    hint: passwordHint.nullish(),
  }),
);

/** Of `rotate-user-account-keys`: the keys together with the master password. */
export const passwordRotationRequest = z.object({
  oldMasterKeyAuthenticationHash: z.string(),
  accountUnlockData: inEitherCase(z.object({ masterPasswordUnlockData: newPassword })),
  accountKeys,
  accountData,
  ...keyIds,
});

export function readPasswordRotation(
  request: z.infer<typeof passwordRotationRequest>,
): KeyRotation & { password: PasswordChange } {
  const { authenticationData, unlockData, hint } =
    request.accountUnlockData.masterPasswordUnlockData;
  return {
    accountKeys: request.accountKeys,
    unlockData,
    // A change of the password ends the other sessions, so none is left to need the token.
    upgradeToken: null,
    vault: readVault(request.accountData, request.newUserKeyId),
    oldUserKeyId: request.oldUserKeyId,
    newUserKeyId: request.newUserKeyId,
    password: {
      currentHash: request.oldMasterKeyAuthenticationHash,
      newHash: authenticationData.masterPasswordAuthenticationHash,
      // As in accounts.routes.ts, the old hint does not stay.
      hint: hint || null,
    },
  };
}
