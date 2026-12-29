import { and, eq, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type { z } from "zod";
import { hashPassword, type PasswordHash } from "../auth/password-hash";
import { confirmPassword } from "../auth/passwords";
import { endOtherSessions, type Session } from "../auth/sessions";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import {
  findMismatch,
  type MasterPasswordUnlock,
  type masterPasswordAuthentication,
  sameKdf,
} from "./account-data";

/** Another client hash, and the same user key wrapped anew. */
export interface Rewrapping {
  /** Of the current password, under the current KDF. */
  masterPasswordHash: string;
  authenticationData: z.infer<typeof masterPasswordAuthentication>;
  unlockData: MasterPasswordUnlock;
}

/** Confirms the current password, and refuses what would lock the user out. */
export async function checkRewrapping(
  env: Env,
  user: User,
  address: string,
  { masterPasswordHash, authenticationData, unlockData }: Rewrapping,
): Promise<void> {
  await confirmPassword(env, user, { clientHash: masterPasswordHash, address });
  const mismatch = findMismatch(authenticationData, unlockData, user.email);
  if (mismatch) throw new ProtocolError(mismatch);
  const knownKeyId = user.masterPasswordUnlock.containedKeyId;
  // Another key would make the whole vault unreadable. Older clients do not send the id.
  if (knownKeyId && unlockData.containedKeyId && unlockData.containedKeyId !== knownKeyId) {
    throw new ProtocolError("Invalid user key sent in master-password unlock data.");
  }
}

/** The statement that stores it. Give what it returns to `expectStored`. */
export function storeRewrapping(
  database: DrizzleD1Database,
  user: User,
  passwordHash: PasswordHash,
  unlockData: MasterPasswordUnlock,
  more: Partial<Pick<User, "email" | "masterPasswordHint" | "securityStamp">> = {},
) {
  const knownKeyId = user.masterPasswordUnlock.containedKeyId;
  return database
    .update(users)
    .set({
      ...passwordHash,
      masterPasswordUnlock: {
        ...unlockData,
        containedKeyId: unlockData.containedKeyId || knownKeyId,
      },
      ...more,
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        // Unless the password, the key or its id has been changed since they were read.
        eq(users.passwordHash, user.passwordHash),
        sql`json_extract(${users.masterPasswordUnlock}, '$.masterKeyWrappedUserKey') = ${user.masterPasswordUnlock.masterKeyWrappedUserKey}`,
        sql`json_extract(${users.masterPasswordUnlock}, '$.containedKeyId') IS ${knownKeyId ?? null}`,
        more.email
          ? sql`not exists (select 1 from users as others where others.email = ${more.email})`
          : undefined,
      ),
    )
    .returning({ id: users.id });
}

export function expectStored(updated: unknown[]): void {
  if (updated.length === 0) {
    throw new ProtocolError("The account has been changed at the same time. Try again");
  }
}

/**
 * Another master password under the same KDF. Every session ends but the one that made the change.
 * The official clients sign out there too, on their own; ours need not.
 */
export async function changePassword(
  env: Env,
  session: Session,
  address: string,
  { hint, ...change }: Rewrapping & { hint: string | null },
): Promise<void> {
  const { user } = session;
  await checkRewrapping(env, user, address, change);
  const { authenticationData, unlockData } = change;
  if (!sameKdf(unlockData.kdf, user.masterPasswordUnlock.kdf)) {
    throw new ProtocolError("The KDF must stay the same");
  }
  const passwordHash = await hashPassword(authenticationData.masterPasswordAuthenticationHash);
  const securityStamp = crypto.randomUUID();
  const database = drizzle(env.DB);
  const [updated] = await database.batch([
    storeRewrapping(database, user, passwordHash, unlockData, {
      masterPasswordHint: hint,
      securityStamp,
    }),
    ...endOtherSessions(database, session, securityStamp),
  ]);
  expectStored(updated);
}
