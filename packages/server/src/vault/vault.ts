import { and, eq, exists, getTableColumns, lt, type SQL, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { ownFolders, ownRecords } from "../access-rules";
import { revised } from "../db/revision";
import {
  folders,
  recordPreferences,
  records,
  type StoredFolder,
  type StoredRecord,
  type User,
  users,
} from "../db/schema";
import { ProtocolError } from "../http/protocol";

// The records and folders of a user in D1. Whoever calls this knows neither the tables nor the limits
// of D1, and need not think of the revision date of the user.
//
// Asked for by its id, a record or a folder that the user may not reach is the same as one that does
// not exist. A list of ids, and the folder of a record that is saved, tell the two apart: what does not
// exist is passed over, since a client may not have synced since it was deleted, and what is another
// user's refuses the request. That gives away only that an id is in use, and ids are random UUIDs, so
// nobody can find one by guessing.

/** Everything a client sends as the content of a record. See records.ts for what is not content. */
export type RecordContent = Record<string, unknown>;

/** The same for a folder. See folders.ts. */
export type FolderContent = Record<string, unknown>;

/** What a user has set for themselves on a record. */
export interface Preferences {
  /** Null for no folder. */
  folderId: string | null;
  /** Undefined to leave it as it is. */
  favorite?: boolean;
}

export type NewRecord = Pick<StoredRecord, "type" | "content"> & Preferences;

/** A record as one user has it. */
export type VaultRecord = StoredRecord & Required<Preferences>;

/**
 * D1 takes 2,000,000 bytes for a row: https://developers.cloudflare.com/d1/platform/limits/. The
 * columns beside the content take under 200 of them.
 */
const MAX_CONTENT_BYTES = 2_000_000 - 1000;

/**
 * The limit for a request with the content of a record or a folder: escapes and spaces take more room
 * in a body than in the vault.
 */
export const MAX_CONTENT_BODY_BYTES = 2 * MAX_CONTENT_BYTES;

/** The limit for a request with a list of ids. See `isOneOf`. */
export const MAX_IDS_BODY_BYTES = 2_000_000;

function checkSize(what: "record" | "folder", content: RecordContent | FolderContent): void {
  if (new TextEncoder().encode(JSON.stringify(content)).length > MAX_CONTENT_BYTES) {
    // Not 413: the Android app shows the message of a 400 only.
    throw new ProtocolError(`The ${what} is too large to be stored`);
  }
}

// Clients that read a record after a push notification take 404 for "deleted", and remove their copy.
// They do not remove it when an edit gets 404.
const notFound = () => new ProtocolError("Resource not found.", 404);

const selectRecords = (database: DrizzleD1Database, user: User, which?: SQL) =>
  database
    .select({
      ...getTableColumns(records),
      folderId: recordPreferences.folderId,
      favorite: sql`coalesce(${recordPreferences.favorite}, 0)`.mapWith(Boolean),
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
  { folderId, favorite }: Preferences,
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
        })
        .from(records)
        .where(and(ownRecords(user), which)),
    )
    .onConflictDoUpdate({
      target: [recordPreferences.userId, recordPreferences.recordId],
      set: { folderId: sql`excluded.folder_id`, favorite },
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
    database.insert(records).values({
      id,
      userId: user.id,
      type,
      content,
      createdAt: revision.revisedAt,
      ...revision,
    }),
    setPreferences(database, user, which, preferences),
    database.update(users).set(revision).where(eq(users.id, user.id)),
    selectRecords(database, user, which),
  ]);
  if (!created) throw new Error("The record is missing right after it was written");
  return created;
}

/** How much older the copy of a client may be. Not every client keeps the date to the millisecond. */
const STALE_AFTER_MS = 2000;

/**
 * Replaces the content of a record and the preferences of the user on it, unless the content has
 * been changed since the revision that the client knows. Of two edits within that tolerance the later
 * one stays, as in Vaultwarden 1.38.0 (src/api/core/ciphers.rs).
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
  throw new ProtocolError(
    "The client copy of this cipher is out of date. Resync the client and try again.",
  );
}

/**
 * Whether a column has one of these ids. They go as one parameter, because D1 takes only 100 of them
 * per query. It takes 2,000,000 bytes for one, and MAX_IDS_BODY_BYTES keeps the lists under that.
 */
const isOneOf = (column: SQLiteColumn, ids: string[]) =>
  sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;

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
 * Refuses a list of ids with one that the user may not reach, before anything is written. `own` is
 * the condition for those they may. Ids that do not exist pass: the write does not find them either.
 */
async function checkIds(
  db: D1Database,
  table: typeof records | typeof folders,
  own: SQL,
  ids: string[],
): Promise<void> {
  // Not `not`: the owner of a record may be null, and then `own` is null as well.
  const others = and(isOneOf(table.id, ids), sql`(${own}) is not true`);
  if ((await drizzle(db).$count(table, others)) > 0) throw notFound();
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

export const listFolders = (db: D1Database, user: User): Promise<StoredFolder[]> =>
  drizzle(db).select().from(folders).where(ownFolders(user)).all();

export async function readFolder(db: D1Database, user: User, id: string): Promise<StoredFolder> {
  const folder = await drizzle(db)
    .select()
    .from(folders)
    .where(and(ownFolders(user), eq(folders.id, id)))
    .get();
  if (!folder) throw notFound();
  return folder;
}

export async function createFolder(
  db: D1Database,
  user: User,
  content: FolderContent,
): Promise<StoredFolder> {
  checkSize("folder", content);
  const database = drizzle(db);
  const revision = revised();
  const folder = { id: crypto.randomUUID(), userId: user.id, content, ...revision };
  await database.batch([
    database.insert(folders).values(folder),
    database.update(users).set(revision).where(eq(users.id, user.id)),
  ]);
  return folder;
}

export async function editFolder(
  db: D1Database,
  user: User,
  id: string,
  content: FolderContent,
): Promise<StoredFolder> {
  checkSize("folder", content);
  await readFolder(db, user, id);
  const database = drizzle(db);
  const revision = revised();
  const [[edited]] = await database.batch([
    database
      .update(folders)
      .set({ content, ...revision })
      .where(and(ownFolders(user), eq(folders.id, id)))
      .returning(),
    database.update(users).set(revision).where(eq(users.id, user.id)),
  ]);
  // Deleted since it was read above.
  if (!edited) throw notFound();
  return edited;
}

/** Deletes the folders of the user that `ids` name, and tells how many there were. */
async function deleteOwnFolders(db: D1Database, user: User, ids: string[]): Promise<number> {
  const database = drizzle(db);
  const which = and(ownFolders(user), isOneOf(folders.id, ids));
  // The folders go last: once they are deleted, `which` no longer tells whether there were any.
  const [, deleted] = await database.batch([
    database
      .update(users)
      .set(revised())
      .where(
        and(
          eq(users.id, user.id),
          exists(database.select({ id: folders.id }).from(folders).where(which)),
        ),
      ),
    database.delete(folders).where(which).returning({ id: folders.id }),
  ]);
  return deleted.length;
}

/** Deletes a folder. The records in it stay, in no folder. */
export async function deleteFolder(db: D1Database, user: User, id: string): Promise<void> {
  if ((await deleteOwnFolders(db, user, [id])) === 0) throw notFound();
}

/** The same for those of these folders that exist, or for none if one of them is another user's. */
export async function deleteFolders(db: D1Database, user: User, ids: string[]): Promise<void> {
  await checkIds(db, folders, ownFolders(user), ids);
  await deleteOwnFolders(db, user, ids);
}
