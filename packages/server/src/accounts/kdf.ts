import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { z } from "zod";
import { hashPassword } from "../auth/password-hash";
import { confirmPassword } from "../auth/passwords";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import {
  findMismatch,
  type Kdf,
  type MasterPasswordUnlock,
  type masterPasswordAuthentication,
} from "./account-data";

/**
 * What our web gives new accounts: NEW_ACCOUNT_KDF in packages/crypto, which the server must not
 * import. So an unknown email looks like an account of our web. An account with any other KDF, as the
 * official clients create on this server, can be told from it.
 */
const UNKNOWN_EMAIL_KDF: Kdf = { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 };

/** The KDF to derive the master key with, asked before sign-in. */
export async function findKdf(db: D1Database, email: string): Promise<Kdf> {
  const user = await drizzle(db)
    .select({ unlock: users.masterPasswordUnlock })
    .from(users)
    .where(eq(users.email, email))
    .get();
  return user?.unlock.kdf ?? UNKNOWN_EMAIL_KDF;
}

interface KdfChange {
  masterPasswordHash: string;
  authenticationData: z.infer<typeof masterPasswordAuthentication>;
  unlockData: MasterPasswordUnlock;
}

/**
 * The same master password under another KDF: another client hash, and the same user key wrapped
 * anew. The security stamp stays, so no session ends.
 */
export async function changeKdf(
  env: Env,
  user: User,
  address: string,
  { masterPasswordHash, authenticationData, unlockData }: KdfChange,
): Promise<void> {
  await confirmPassword(env, user, { clientHash: masterPasswordHash, address });
  const mismatch = findMismatch(authenticationData, unlockData, user.email);
  if (mismatch) throw new ProtocolError(mismatch);
  const knownKeyId = user.masterPasswordUnlock.containedKeyId;
  // Another key would make the whole vault unreadable. Older clients do not send the id.
  if (knownKeyId && unlockData.containedKeyId && unlockData.containedKeyId !== knownKeyId) {
    throw new ProtocolError("Invalid user key sent in master-password unlock data.");
  }

  const updated = await drizzle(env.DB)
    .update(users)
    .set({
      ...(await hashPassword(authenticationData.masterPasswordAuthenticationHash)),
      masterPasswordUnlock: {
        ...unlockData,
        containedKeyId: unlockData.containedKeyId || knownKeyId,
      },
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        // Unless the password, or the id of the key, has been changed since they were read.
        eq(users.passwordHash, user.passwordHash),
        sql`json_extract(${users.masterPasswordUnlock}, '$.containedKeyId') IS ${knownKeyId ?? null}`,
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) {
    throw new ProtocolError("The account has been changed at the same time. Try again");
  }
}

/**
 * A client reports the id of the user key when sign-in did not give it one, as for the v1 accounts
 * that phones register. Only once: afterwards the id changes together with the key.
 */
export async function setUserKeyId(db: D1Database, user: User, userKeyId: string): Promise<void> {
  const unlock = users.masterPasswordUnlock;
  const updated = await drizzle(db)
    .update(users)
    .set({
      masterPasswordUnlock: sql`json_set(${unlock}, '$.containedKeyId', ${userKeyId})`,
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        sql`coalesce(json_extract(${unlock}, '$.containedKeyId'), '') = ''`,
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) throw new ProtocolError("User key id is already set.");
}
