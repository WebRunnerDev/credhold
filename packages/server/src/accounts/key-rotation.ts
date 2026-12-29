import { and, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import { hashPassword, type PasswordHash } from "../auth/password-hash";
import { confirmPassword } from "../auth/passwords";
import { endOtherSessions, type Session } from "../auth/sessions";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { checkRotatedVault, type RotatedVault, rotateVault } from "../vault/rotation";
import {
  type AccountKeys,
  type MasterPasswordUnlock,
  sameKdf,
  type V2UpgradeToken,
} from "./account-data";
import { expectStored } from "./master-password";

// The client makes another user key and sends everything that the old one had encrypted. The checks
// follow the official server (src/Core/KeyManagement/UserKey of bitwarden/server) and Vaultwarden 1.38.0
// (src/api/core/accounts.rs), https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

export interface KeyRotation {
  accountKeys: AccountKeys;
  /** The new user key, wrapped with the master password. */
  unlockData: MasterPasswordUnlock;
  /** Only when the account becomes v2, and the client wants its other sessions to go on. */
  upgradeToken: V2UpgradeToken | null;
  vault: RotatedVault;
  oldUserKeyId?: string | null;
  newUserKeyId?: string | null;
}

export interface PasswordChange {
  currentHash: string;
  newHash: string;
  hint: string | null;
}

const isV2 = ({ signatureKeyPair }: AccountKeys) => Boolean(signatureKeyPair);

/** The number before the first dot of what the SDK has encrypted: 2 for a v1 key, 7 for a v2 one. */
const isEncryptedBy = (version: "v1" | "v2", encrypted: string) =>
  encrypted.startsWith(version === "v1" ? "2." : "7.");

/** What is wrong with the new keys of the account, if anything. The key pairs themselves must stay. */
function findKeysFault(keys: AccountKeys, current: AccountKeys): string | undefined {
  const { publicKey, wrappedPrivateKey } = keys.publicKeyEncryptionKeyPair;
  if (publicKey !== current.publicKeyEncryptionKeyPair.publicKey) {
    return "Changing the asymmetric keypair is not possible during key rotation";
  }
  if (!keys.signatureKeyPair) {
    if (isV2(current)) {
      return "Cannot downgrade an account from v2 to v1 encryption during key rotation";
    }
    if (!isEncryptedBy("v1", wrappedPrivateKey)) {
      return "The private key is not encrypted with a v1 user key";
    }
    return;
  }
  const { verifyingKey, wrappedSigningKey } = keys.signatureKeyPair;
  if (!isEncryptedBy("v2", wrappedPrivateKey) || !isEncryptedBy("v2", wrappedSigningKey)) {
    return "The private keys are not encrypted with a v2 user key";
  }
  if (current.signatureKeyPair && verifyingKey !== current.signatureKeyPair.verifyingKey) {
    return "Changing the verifying key is not possible during key rotation";
  }
}

/** Refuses what would lock the user out, all but the vault. */
function checkKeys(user: User, rotation: KeyRotation): void {
  const { accountKeys, unlockData, oldUserKeyId, newUserKeyId } = rotation;
  const current = user.masterPasswordUnlock;
  if (oldUserKeyId && current.containedKeyId && oldUserKeyId !== current.containedKeyId) {
    throw new ProtocolError(
      "The user key being rotated is not the current user key. Sync and try again.",
      409,
    );
  }
  if (!sameKdf(unlockData.kdf, current.kdf) || unlockData.salt !== user.email) {
    throw new ProtocolError("The provided master password unlock data is not valid for this user.");
  }
  if ((unlockData.containedKeyId ?? null) !== (newUserKeyId ?? null)) {
    throw new ProtocolError("Invalid user key sent in master-password unlock data.");
  }
  const fault = findKeysFault(accountKeys, user.accountKeys);
  if (fault) throw new ProtocolError(fault);
}

/**
 * Replaces the keys and everything they encrypt, or nothing at all: D1 runs a batch as one
 * transaction, and every statement in it does nothing if the account or the vault has been changed
 * since the user was read. Every session ends but the one that made the change. When the account
 * becomes v2 and there is a token for the other sessions, they stay.
 */
async function storeRotation(
  env: Env,
  session: Session,
  { accountKeys, unlockData, upgradeToken, vault }: KeyRotation,
  password?: PasswordHash & Pick<User, "masterPasswordHint">,
): Promise<void> {
  const { user } = session;
  await checkRotatedVault(env.DB, user, vault);
  const database = drizzle(env.DB);
  const revision = revised();
  const keepsSessions = upgradeToken !== null && !isV2(user.accountKeys) && isV2(accountKeys);
  const securityStamp = keepsSessions ? user.securityStamp : crypto.randomUUID();
  // Every write to the vault or to the keys moves the revision date. See db/revision.ts.
  const unchanged = and(
    eq(users.id, user.id),
    eq(users.revisedAt, user.revisedAt),
    eq(users.passwordHash, user.passwordHash),
  );
  const storing = database
    .update(users)
    .set({
      ...password,
      masterPasswordUnlock: unlockData,
      accountKeys,
      v2UpgradeToken: keepsSessions ? upgradeToken : null,
      securityStamp,
      ...revision,
    })
    .where(unchanged)
    .returning({ id: users.id });
  const statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    storing,
    ...endOtherSessions(database, session, securityStamp),
  ];
  // The vault goes before the user: once the user has the new date, `unchanged` is no longer true.
  const vaultStatements = rotateVault(database, user, vault, revision, unchanged);
  statements.unshift(...vaultStatements);
  const results = await database.batch(statements);
  expectStored(results[vaultStatements.length] as { id: string }[]);
}

/** Rotates the keys under the same master password. As in the official server, the session is enough. */
export async function rotateKeys(env: Env, session: Session, rotation: KeyRotation): Promise<void> {
  checkKeys(session.user, rotation);
  await storeRotation(env, session, rotation);
}

/** Rotates the keys and changes the master password. */
export async function rotateKeysAndPassword(
  env: Env,
  session: Session,
  address: string,
  { password, ...rotation }: KeyRotation & { password: PasswordChange },
): Promise<void> {
  const { user } = session;
  await confirmPassword(env, user, { clientHash: password.currentHash, address });
  checkKeys(user, rotation);
  await storeRotation(env, session, rotation, {
    ...(await hashPassword(password.newHash)),
    masterPasswordHint: password.hint,
  });
}
