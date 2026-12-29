import { and, eq, exists, isNotNull, isNull, not, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { ownRecords } from "../access-rules";
import { revised } from "../db/revision";
import { recordPreferences, records, type User, users } from "../db/schema";
import { checkIds, isOneOf, notFound } from "./ids";
import { selectRecords, type VaultRecord } from "./records";

// The states of a record: in the trash or not, in the archive or not, and gone for good. The first two
// do not touch each other: an archived record that comes back from the trash is in the archive again.
// As with records.ts, whoever calls this need not think of the revision date of the user.

/** Goes before the write itself, after which `which` may no longer find the records. */
const reviseUserOf = (database: DrizzleD1Database, user: User, which: SQL | undefined) =>
  database
    .update(users)
    .set(revised())
    .where(
      and(
        eq(users.id, user.id),
        exists(database.select({ id: records.id }).from(records).where(which)),
      ),
    );

/**
 * The statements of a change of state, for those of these records that are the user's. One that is in
 * the wanted state already stays as it is, dates included.
 */
type Change = (
  database: DrizzleD1Database,
  user: User,
  ids: string[],
) => [BatchItem<"sqlite">, BatchItem<"sqlite">];

const trashing: Change = (database, user, ids) => {
  const which = and(ownRecords(user), isOneOf(records.id, ids), isNull(records.deletedAt));
  const revision = revised();
  return [
    reviseUserOf(database, user, which),
    database
      .update(records)
      .set({ deletedAt: revision.revisedAt, ...revision })
      .where(which),
  ];
};

const restoring: Change = (database, user, ids) => {
  const which = and(ownRecords(user), isOneOf(records.id, ids), isNotNull(records.deletedAt));
  return [
    reviseUserOf(database, user, which),
    database
      .update(records)
      .set({ deletedAt: null, ...revised() })
      .where(which),
  ];
};

/** Sets only when the user archived the records: the archive is their own, as the folder is (ADR 0011). */
const settingArchive =
  (archivedAt: Date | null): Change =>
  (database, user, ids) => {
    const isArchived = exists(
      database
        .select({ id: recordPreferences.recordId })
        .from(recordPreferences)
        .where(
          and(
            eq(recordPreferences.userId, user.id),
            eq(recordPreferences.recordId, records.id),
            isNotNull(recordPreferences.archivedAt),
          ),
        ),
    );
    const which = and(
      ownRecords(user),
      isOneOf(records.id, ids),
      archivedAt ? not(isArchived) : isArchived,
    );
    return [
      reviseUserOf(database, user, which),
      database
        .insert(recordPreferences)
        .select(
          database
            .select({
              userId: sql`${user.id}`.as("user_id"),
              recordId: records.id,
              folderId: sql`null`.as("folder_id"),
              favorite: sql`0`.as("favorite"),
              archivedAt: sql`${archivedAt?.getTime() ?? null}`.as("archived_at"),
            })
            .from(records)
            .where(which),
        )
        .onConflictDoUpdate({
          target: [recordPreferences.userId, recordPreferences.recordId],
          set: { archivedAt },
        }),
    ];
  };

/** Returns all of these records that are the user's, whether or not they had to be changed. */
async function change(
  db: D1Database,
  user: User,
  ids: string[],
  statements: Change,
): Promise<VaultRecord[]> {
  const database = drizzle(db);
  const [, , current] = await database.batch([
    ...statements(database, user, ids),
    selectRecords(database, user, isOneOf(records.id, ids)),
  ]);
  return current;
}

async function changeOne(
  db: D1Database,
  user: User,
  id: string,
  statements: Change,
): Promise<VaultRecord> {
  const [current] = await change(db, user, [id], statements);
  if (!current) throw notFound();
  return current;
}

/** The same for a list of ids, or for none of them if one is another user's record. */
async function changeMany(
  db: D1Database,
  user: User,
  ids: string[],
  statements: Change,
): Promise<VaultRecord[]> {
  await checkIds(db, records, ownRecords(user), ids);
  return change(db, user, ids, statements);
}

export const trashRecord = (db: D1Database, user: User, id: string) =>
  changeOne(db, user, id, trashing);

/** Nobody asks for the records in return, and to read them all could take a lot of memory. */
export async function trashRecords(db: D1Database, user: User, ids: string[]): Promise<void> {
  await checkIds(db, records, ownRecords(user), ids);
  const database = drizzle(db);
  await database.batch(trashing(database, user, ids));
}

export const restoreRecord = (db: D1Database, user: User, id: string) =>
  changeOne(db, user, id, restoring);

export const restoreRecords = (db: D1Database, user: User, ids: string[]) =>
  changeMany(db, user, ids, restoring);

export const archiveRecord = (db: D1Database, user: User, id: string) =>
  changeOne(db, user, id, settingArchive(new Date()));

export const archiveRecords = (db: D1Database, user: User, ids: string[]) =>
  changeMany(db, user, ids, settingArchive(new Date()));

export const unarchiveRecord = (db: D1Database, user: User, id: string) =>
  changeOne(db, user, id, settingArchive(null));

export const unarchiveRecords = (db: D1Database, user: User, ids: string[]) =>
  changeMany(db, user, ids, settingArchive(null));

/** Deletes the records for good, with what the user had set on them, and tells how many there were. */
async function deleteOwnRecords(db: D1Database, user: User, ids: string[]): Promise<number> {
  const database = drizzle(db);
  const which = and(ownRecords(user), isOneOf(records.id, ids));
  const [, deleted] = await database.batch([
    reviseUserOf(database, user, which),
    database.delete(records).where(which).returning({ id: records.id }),
  ]);
  return deleted.length;
}

export async function deleteRecord(db: D1Database, user: User, id: string): Promise<void> {
  if ((await deleteOwnRecords(db, user, [id])) === 0) throw notFound();
}

export async function deleteRecords(db: D1Database, user: User, ids: string[]): Promise<void> {
  await checkIds(db, records, ownRecords(user), ids);
  await deleteOwnRecords(db, user, ids);
}
