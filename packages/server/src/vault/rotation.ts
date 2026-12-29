import { and, eq, exists, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { ownFolders, ownRecords } from "../access-rules";
import { inChunks, MAX_PARAMETERS } from "../db/parameters";
import { folders, records, type StoredRecord, type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { checkSize, type FolderContent } from "./content";
import { checkIds } from "./ids";
import { outOfDate, STALE_AFTER_MS } from "./records";

// The vault encrypted with another user key. By the owner and not by `ownRecords`: a record that the
// user may merely reach is not encrypted with their key.

export interface RotatedRecord extends Pick<StoredRecord, "id" | "type" | "content"> {
  lastKnownRevisionDate?: Date;
}

export interface RotatedVault {
  records: RotatedRecord[];
  folders: { id: string; content: FolderContent }[];
}

/**
 * Refuses a vault without some record or folder of the user, in the trash and the archive too: nobody
 * could read it any more. Refuses an old copy of a record as well, or a later edit would be lost. Of a
 * folder the client does not tell how old its copy is. What has been deleted meanwhile is passed over.
 */
export async function checkRotatedVault(
  db: D1Database,
  user: User,
  vault: RotatedVault,
): Promise<void> {
  for (const { content } of vault.records) checkSize("record", content);
  for (const { content } of vault.folders) checkSize("folder", content);

  const rotated = new Map(vault.records.map((record) => [record.id, record]));
  const rotatedFolders = new Set(vault.folders.map(({ id }) => id));
  await checkIds(db, records, ownRecords(user), [...rotated.keys()]);
  await checkIds(db, folders, ownFolders(user), [...rotatedFolders]);

  const database = drizzle(db);
  const [storedRecords, storedFolders] = await database.batch([
    database
      .select({ id: records.id, revisedAt: records.revisedAt })
      .from(records)
      .where(eq(records.userId, user.id)),
    database.select({ id: folders.id }).from(folders).where(eq(folders.userId, user.id)),
  ]);
  if (storedRecords.some(({ id }) => !rotated.has(id))) {
    throw new ProtocolError("All existing ciphers must be included in the rotation");
  }
  if (storedFolders.some(({ id }) => !rotatedFolders.has(id))) {
    throw new ProtocolError("All existing folders must be included in the rotation");
  }
  for (const { id, revisedAt } of storedRecords) {
    const known = rotated.get(id)?.lastKnownRevisionDate;
    if (known && revisedAt.getTime() >= known.getTime() + STALE_AFTER_MS) throw outOfDate();
  }
}

/** Those of the statements below that are not of a row: the revision, the owner and `unchanged`. */
const OTHER_PARAMETERS = 10;

/** The rows, in tables that each fit in one statement. Their columns are column1, column2 and so on. */
const asTables = (rows: (string | number)[][]) =>
  inChunks(rows, Math.floor((MAX_PARAMETERS - OTHER_PARAMETERS) / (rows[0]?.length ?? 1))).map(
    (chunk) => {
      const values = chunk.map((row) => {
        const parameters = row.map((value) => sql`${value}`);
        return sql`(${sql.join(parameters, sql`, `)})`;
      });
      return sql`(values ${sql.join(values, sql`, `)}) as rotated`;
    },
  );

/**
 * The statements that store the vault, if the user is still `unchanged`. The folder, the favorite mark
 * and the dates of the trash and the archive stay as they are: they are not encrypted.
 */
export function rotateVault(
  database: DrizzleD1Database,
  user: User,
  vault: RotatedVault,
  revision: { revisedAt: Date },
  unchanged: SQL | undefined,
): BatchItem<"sqlite">[] {
  const ifUnchanged = exists(database.select({ id: users.id }).from(users).where(unchanged));
  const recordRows = vault.records.map(({ id, type, content }) => [
    id,
    type,
    JSON.stringify(content),
  ]);
  const folderRows = vault.folders.map(({ id, content }) => [id, JSON.stringify(content)]);
  return [
    ...asTables(recordRows).map((table) =>
      database
        .update(records)
        .set({ type: sql`rotated.column2`, content: sql`rotated.column3`, ...revision })
        .from(table)
        .where(and(eq(records.id, sql`rotated.column1`), eq(records.userId, user.id), ifUnchanged)),
    ),
    ...asTables(folderRows).map((table) =>
      database
        .update(folders)
        .set({ content: sql`rotated.column2`, ...revision })
        .from(table)
        .where(and(eq(folders.id, sql`rotated.column1`), eq(folders.userId, user.id), ifUnchanged)),
    ),
  ];
}
