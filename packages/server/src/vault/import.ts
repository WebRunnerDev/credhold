import { and, eq, getTableColumns, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { ownFolders } from "../access-rules";
import { revised } from "../db/revision";
import { folders, recordPreferences, records, type User, users } from "../db/schema";
import { checkSize, type FolderContent, type RecordContent } from "./content";
import { eachItem } from "./import-faults";

// Many records and folders at once in D1. As with records.ts, whoever calls this knows neither the
// tables nor the limits of D1, and need not think of the revision date of the user.

export interface VaultImport {
  folders: {
    /** That of a folder which the user may already have. */
    id: unknown;
    content: FolderContent;
  }[];
  records: {
    type: number;
    content: RecordContent;
    favorite: boolean;
    /** Null for a record that is not in the archive. */
    archivedAt: Date | null;
    /** The position of its folder among `folders`, if it goes in one. */
    folder?: number;
  }[];
}

/** https://developers.cloudflare.com/d1/platform/limits/ */
const MAX_PARAMETERS = 100;

/** The rows, in lists that each fit in one INSERT: every column of every row is a parameter. */
function inStatements<Row>(table: SQLiteTable, rows: Row[]): Row[][] {
  const size = Math.floor(MAX_PARAMETERS / Object.keys(getTableColumns(table)).length);
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );
}

/**
 * Writes everything or nothing: D1 runs a batch as one transaction, and counts it as one query
 * however many statements it has. A folder that the user already has is used as it is. Any other id
 * is as good as none, even if it is another user's: a file exported from one account and imported
 * into another has the ids of the first.
 */
export async function importVault(
  db: D1Database,
  user: User,
  { folders: wantedFolders, records: wantedRecords }: VaultImport,
): Promise<void> {
  eachItem("folders", wantedFolders, ({ content }) => checkSize("folder", content));
  eachItem("ciphers", wantedRecords, ({ content }) => checkSize("record", content));

  const database = drizzle(db);
  const revision = revised();
  const own = await database.select({ id: folders.id }).from(folders).where(ownFolders(user));
  const ownIds = new Set<unknown>(own.map(({ id }) => id));

  const newFolders: (typeof folders.$inferInsert)[] = [];
  const folderIds = wantedFolders.map(({ id, content }) => {
    if (ownIds.has(id)) return id;
    const folder = { id: crypto.randomUUID(), userId: user.id, content, ...revision };
    newFolders.push(folder);
    return folder.id;
  });
  // The clients need not sync if nothing is new.
  if (newFolders.length + wantedRecords.length === 0) return;

  const newRecords = wantedRecords.map(({ type, content }) => ({
    id: crypto.randomUUID(),
    userId: user.id,
    type,
    content,
    createdAt: revision.revisedAt,
    ...revision,
  }));
  const preferences = wantedRecords.map(({ favorite, archivedAt, folder }, index) => [
    newRecords[index]?.id,
    folder === undefined ? null : folderIds[folder],
    favorite ? 1 : 0,
    archivedAt?.getTime() ?? null,
  ]);

  const statements: BatchItem<"sqlite">[] = [
    ...inStatements(folders, newFolders).map((rows) => database.insert(folders).values(rows)),
    ...inStatements(records, newRecords).map((rows) => database.insert(records).values(rows)),
    // The folder is looked up again: if it has been deleted since, the record ends up in none.
    database.insert(recordPreferences).select(sql`
      select ${user.id}, value ->> 0,
        (select ${folders.id} from ${folders}
          where ${and(ownFolders(user), eq(folders.id, sql`value ->> 1`))}),
        value ->> 2, value ->> 3
      from json_each(${JSON.stringify(preferences)})`),
  ];
  await database.batch([
    database.update(users).set(revision).where(eq(users.id, user.id)),
    ...statements,
  ]);
}
