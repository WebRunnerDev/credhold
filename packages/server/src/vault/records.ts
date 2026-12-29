import { and, eq, exists, getTableColumns, lt, type SQL, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { ownFolders, ownRecords } from "../access-rules";
import { revised } from "../db/revision";
import {
  folders,
  recordPreferences,
  records,
  type StoredRecord,
  type User,
  users,
} from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { checkSize } from "./content";
import { checkIds, isOneOf, notFound } from "./ids";
import { hasSameKey, insertWithSameKey, keyChanged, withSameKey } from "./user-key";

// The records of a user in D1. Whoever calls this knows neither the tables nor the limits of D1, and need
// not think of the revision date of the user. What a request learns about an id is told in ids.ts.

/** What a user has set for themselves on a record. */
export interface Preferences {
  /** Null for no folder. */
  folderId: string | null;
  /** Undefined to leave it as it is. */
  favorite?: boolean;
  /** Null for a record that is not in the archive. Undefined to leave it as it is. */
  archivedAt?: Date | null;
}

export type NewRecord = Pick<StoredRecord, "type" | "content"> & Preferences;

/** A record as one user has it. */
export type VaultRecord = StoredRecord & Required<Preferences>;

/** For a write that answers with the records as it left them: this goes last in its batch. */
export const selectRecords = (database: DrizzleD1Database, user: User, which?: SQL) =>
  database
    .select({
      ...getTableColumns(records),
      folderId: recordPreferences.folderId,
      favorite: sql`coalesce(${recordPreferences.favorite}, 0)`.mapWith(Boolean),
      archivedAt: recordPreferences.archivedAt,
    })
    .from(records)
    .leftJoin(
      recordPreferences,
      and(eq(recordPreferences.recordId, records.id), eq(recordPreferences.userId, user.id)),
    )
    .where(and(ownRecords(user), which));

export const listRecords = (db: D1Database, user: User): Promise<VaultRecord[]> =>
  selectRecords(drizzle(db), user).all();

export async function readRecord(db: D1Database, user: User, id: string): Promise<VaultRecord> {
  const record = await selectRecords(drizzle(db), user, eq(records.id, id)).get();
  if (!record) throw notFound();
  return record;
}

/**
 * Refuses a folder of another user, before anything is written. One that does not exist is refused
 * only if it `mustExist`: a client that has not synced since the folder was deleted still names it,
 * and `setPreferences` then puts the record in no folder.
 */
async function checkFolder(
  db: D1Database,
  user: User,
  id: string | null,
  { mustExist = false } = {},
): Promise<void> {
  if (id === null) return;
  const folder = await drizzle(db)
    .select({ userId: folders.userId })
    .from(folders)
    .where(eq(folders.id, id))
    .get();
  if (folder ? folder.userId !== user.id : mustExist) throw new ProtocolError("Invalid folder");
}

/**
 * The statement that sets the preferences of the user on the records that `which` selects. The
 * folder is looked up here again: if it does not exist, or has been deleted since `checkFolder`, the
 * records end up in no folder.
 */
const setPreferences = (
  database: DrizzleD1Database,
  user: User,
  which: SQL | undefined,
  { folderId, favorite, archivedAt }: Preferences,
) =>
  database
    .insert(recordPreferences)
    .select(
      database
        .select({
          userId: sql`${user.id}`.as("user_id"),
          recordId: records.id,
          folderId: sql`(${database
            .select({ id: folders.id })
            .from(folders)
            .where(and(ownFolders(user), eq(folders.id, folderId ?? "")))})`.as("folder_id"),
          favorite: sql`${favorite ? 1 : 0}`.as("favorite"),
          archivedAt: sql`${archivedAt?.getTime() ?? null}`.as("archived_at"),
        })
        .from(records)
        .where(and(ownRecords(user), which)),
    )
    .onConflictDoUpdate({
      target: [recordPreferences.userId, recordPreferences.recordId],
      set: { folderId: sql`excluded.folder_id`, favorite, archivedAt },
    });

export async function createRecord(
  db: D1Database,
  user: User,
  { type, content, ...preferences }: NewRecord,
): Promise<VaultRecord> {
  checkSize("record", content);
  await checkFolder(db, user, preferences.folderId);
  const database = drizzle(db);
  const revision = revised();
  const id = crypto.randomUUID();
  const which = eq(records.id, id);
  const [, , , [created]] = await database.batch([
    insertWithSameKey(database, user, records, [
      {
        id,
        userId: user.id,
        type,
        content,
        createdAt: revision.revisedAt,
        deletedAt: null,
        ...revision,
      },
    ]),
    setPreferences(database, user, which, preferences),
    database.update(users).set(revision).where(withSameKey(user)),
    selectRecords(database, user, which),
  ]);
  if (!created) throw keyChanged();
  return created;
}

/** How much older the copy of a client may be. Not every client keeps the date to the millisecond. */
export const STALE_AFTER_MS = 2000;

export const outOfDate = () =>
  new ProtocolError(
    "The client copy of this cipher is out of date. Resync the client and try again.",
  );

/**
 * Replaces the content of a record and the preferences of the user on it, unless the content or the
 * user key has been changed since the revision that the client knows. Of two edits within that
 * tolerance the later one stays, as in Vaultwarden 1.38.0 (src/api/core/ciphers.rs).
 */
export async function editRecord(
  db: D1Database,
  user: User,
  id: string,
  { type, content, ...preferences }: NewRecord,
  lastKnownRevisionDate?: Date,
): Promise<VaultRecord> {
  checkSize("record", content);
  await checkFolder(db, user, preferences.folderId);
  const database = drizzle(db);
  const revision = revised();
  const which = eq(records.id, id);
  const editable = and(
    ownRecords(user),
    which,
    hasSameKey(database, user),
    lastKnownRevisionDate &&
      lt(records.revisedAt, new Date(lastKnownRevisionDate.getTime() + STALE_AFTER_MS)),
  );
  // The record goes last: once it has the new date, `editable` no longer tells whether it was.
  const [, , [edited], [current]] = await database.batch([
    setPreferences(database, user, editable, preferences),
    database
      .update(users)
      .set(revision)
      .where(
        and(
          eq(users.id, user.id),
          exists(database.select({ id: records.id }).from(records).where(editable)),
        ),
      ),
    database
      .update(records)
      .set({ type, content, ...revision })
      .where(editable)
      .returning({ id: records.id }),
    selectRecords(database, user, which),
  ]);
  if (!current) throw notFound();
  if (edited) return current;
  // A rotation too leaves the client with an old copy.
  throw outOfDate();
}

/**
 * Sets the preferences of the user on a record. Its content and its revision date stay: nobody's copy
 * of it gets out of date.
 */
export async function preferRecord(
  db: D1Database,
  user: User,
  id: string,
  preferences: Preferences,
): Promise<VaultRecord> {
  await readRecord(db, user, id);
  await checkFolder(db, user, preferences.folderId);
  const database = drizzle(db);
  const which = eq(records.id, id);
  const [, , [current]] = await database.batch([
    setPreferences(database, user, which, preferences),
    database.update(users).set(revised()).where(eq(users.id, user.id)),
    selectRecords(database, user, which),
  ]);
  // Deleted since it was read above.
  if (!current) throw notFound();
  return current;
}

/**
 * Puts those of these records that exist in the folder, or none if one of them is another user's. As
 * in `preferRecord`, the records themselves stay as they are.
 */
export async function moveRecords(
  db: D1Database,
  user: User,
  ids: string[],
  folderId: string | null,
): Promise<void> {
  const database = drizzle(db);
  const which = and(ownRecords(user), isOneOf(records.id, ids));
  await checkIds(db, records, ownRecords(user), ids);
  // Unlike an edit, a move is about nothing but the folder.
  await checkFolder(db, user, folderId, { mustExist: true });
  await database.batch([
    setPreferences(database, user, which, { folderId }),
    database
      .update(users)
      .set(revised())
      .where(
        and(
          eq(users.id, user.id),
          exists(database.select({ id: records.id }).from(records).where(which)),
        ),
      ),
  ]);
}
