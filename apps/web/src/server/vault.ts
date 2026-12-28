import { and, eq, exists, getTableColumns, lt, type SQL, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { ownFolders, ownRecords } from "./access-rules";
import {
  folders,
  recordPreferences,
  records,
  type StoredFolder,
  type StoredRecord,
  type User,
  users,
} from "./db/schema";
import { ProtocolError } from "./protocol";
import { revised } from "./revision";

// The records and folders of a user in D1. Whoever calls this knows neither the tables nor the limits
// of D1, and need not think of the revision date of the user. A record or a folder that the user may
// not reach is the same as one that does not exist.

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

/** Refuses a folder that the user does not have, before anything is written. */
async function checkFolder(db: D1Database, user: User, id: string | null): Promise<void> {
  if (id === null) return;
  const folder = await drizzle(db)
    .select({ id: folders.id })
    .from(folders)
    .where(and(ownFolders(user), eq(folders.id, id)))
    .get();
  if (!folder) throw new ProtocolError("Invalid folder");
}

/**
 * The statement that sets the preferences of the user on the records that `which` selects. The
 * folder is looked up again: if it has been deleted since `checkFolder`, the records end up in no
 * folder, as if it were deleted right after.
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

/** The limit for a request with a list of ids. */
export const MAX_IDS_BODY_BYTES = 2_000_000;

/**
 * Sets the preferences of the user on all of these records, or on none if one of them is missing.
 * The content and the revision date of the records stay: nobody's copy of them gets out of date.
 */
export async function preferRecords(
  db: D1Database,
  user: User,
  ids: string[],
  preferences: Preferences,
): Promise<void> {
  const database = drizzle(db);
  const which = isOneOf(records.id, ids);
  const own = await database.$count(records, and(ownRecords(user), which));
  if (own !== new Set(ids).size) throw notFound();
  await checkFolder(db, user, preferences.folderId);
  await database.batch([
    setPreferences(database, user, which, preferences),
    database.update(users).set(revised()).where(eq(users.id, user.id)),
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

/**
 * Deletes all of these folders, or none if one of them is missing. The records in them stay, in no
 * folder.
 */
export async function deleteFolders(db: D1Database, user: User, ids: string[]): Promise<void> {
  const database = drizzle(db);
  const which = and(ownFolders(user), isOneOf(folders.id, ids));
  if ((await database.$count(folders, which)) !== new Set(ids).size) throw notFound();
  await database.batch([
    database.delete(folders).where(which),
    database.update(users).set(revised()).where(eq(users.id, user.id)),
  ]);
}
