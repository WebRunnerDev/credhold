import { and, type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type { folders, records } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";

// Asked for by its id, a record or a folder that the user may not reach is the same as one that does
// not exist. A list of ids, and the folder of a record that is saved, tell the two apart: what does not
// exist is passed over, since a client may not have synced since it was deleted, and what is another
// user's refuses the request. That gives away only that an id is in use, and ids are random UUIDs, so
// nobody can find one by guessing. Only an import does not refuse another user's folder: it makes a new
// one for any folder id that is not the user's own (see import.ts).

/** Only the length of an id, so that "/organization-details" and the like stay unknown paths. */
export const ID_PATH = "/:id{[0-9a-f-]{36}}";

/** The limit for a request with a list of ids. See `isOneOf`. */
export const MAX_IDS_BODY_BYTES = 2_000_000;

/** What the official clients send for several records or folders at once. */
export const idsRequest = z.object({ ids: z.array(z.string()) });

// Clients that read a record after a push notification take 404 for "deleted", and remove their copy.
// They do not remove it when an edit gets 404.
export const notFound = () => new ProtocolError("Resource not found.", 404);

/**
 * Whether a column has one of these ids. They go as one parameter, because D1 takes only 100 of them
 * per query. It takes 2,000,000 bytes for one, and MAX_IDS_BODY_BYTES keeps the lists under that.
 */
export const isOneOf = (column: SQLiteColumn, ids: string[]) =>
  sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;

/**
 * Refuses a list of ids with one that the user may not reach, before anything is written. `own` is
 * the condition for those they may. Ids that do not exist pass: the write does not find them either.
 */
export async function checkIds(
  db: D1Database,
  table: typeof records | typeof folders,
  own: SQL,
  ids: string[],
): Promise<void> {
  // Not `not`: the owner of a record may be null, and then `own` is null as well.
  const others = and(isOneOf(table.id, ids), sql`(${own}) is not true`);
  if ((await drizzle(db).$count(table, others)) > 0) throw notFound();
}
