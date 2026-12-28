import { and, eq, exists, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ownRecords } from "./access-rules";
import { records, type StoredRecord, type User, users } from "./db/schema";
import { ProtocolError } from "./protocol";
import { revised } from "./revision";

// The records of a user in D1. Whoever calls this knows neither the tables nor the limits of D1, and
// need not think of the revision date of the user. A record that the user may not reach is the same
// as one that does not exist.

/** Everything a client sends as the content of a record. See records.ts for what is not content. */
export type RecordContent = Record<string, unknown>;

export type NewRecord = Pick<StoredRecord, "type" | "content">;

/**
 * D1 takes 2,000,000 bytes for a row: https://developers.cloudflare.com/d1/platform/limits/. The
 * columns beside the content take under 200 of them.
 */
const MAX_CONTENT_BYTES = 2_000_000 - 1000;

function checkSize(content: RecordContent): void {
  if (new TextEncoder().encode(JSON.stringify(content)).length > MAX_CONTENT_BYTES) {
    // Not 413: the Android app shows the message of a 400 only.
    throw new ProtocolError("The record is too large to be stored");
  }
}

// Clients that read a record after a push notification take 404 for "deleted", and remove their copy.
// They do not remove it when an edit gets 404.
const noSuchRecord = () => new ProtocolError("Resource not found.", 404);

export const listRecords = (db: D1Database, user: User): Promise<StoredRecord[]> =>
  drizzle(db).select().from(records).where(ownRecords(user)).all();

export async function readRecord(db: D1Database, user: User, id: string): Promise<StoredRecord> {
  const record = await drizzle(db)
    .select()
    .from(records)
    .where(and(ownRecords(user), eq(records.id, id)))
    .get();
  if (!record) throw noSuchRecord();
  return record;
}

export async function createRecord(
  db: D1Database,
  user: User,
  { type, content }: NewRecord,
): Promise<StoredRecord> {
  checkSize(content);
  const database = drizzle(db);
  const revision = revised();
  const record = {
    id: crypto.randomUUID(),
    userId: user.id,
    type,
    content,
    createdAt: revision.revisedAt,
    ...revision,
  };
  await database.batch([
    database.insert(records).values(record),
    database.update(users).set(revision).where(eq(users.id, user.id)),
  ]);
  return record;
}

/** How much older the copy of a client may be. Not every client keeps the date to the millisecond. */
const STALE_AFTER_MS = 2000;

/**
 * Replaces the content of a record, unless it has been changed since the revision that the client
 * knows. Of two edits within that tolerance the later one stays, as in Vaultwarden 1.38.0
 * (src/api/core/ciphers.rs).
 */
export async function editRecord(
  db: D1Database,
  user: User,
  id: string,
  { type, content }: NewRecord,
  lastKnownRevisionDate?: Date,
): Promise<StoredRecord> {
  checkSize(content);
  const database = drizzle(db);
  const revision = revised();
  const own = and(ownRecords(user), eq(records.id, id));
  const [[edited]] = await database.batch([
    database
      .update(records)
      .set({ type, content, ...revision })
      .where(
        and(
          own,
          lastKnownRevisionDate &&
            lt(records.revisedAt, new Date(lastKnownRevisionDate.getTime() + STALE_AFTER_MS)),
        ),
      )
      .returning(),
    // Only if the statement above has changed the record.
    database
      .update(users)
      .set(revision)
      .where(
        and(
          eq(users.id, user.id),
          exists(
            database
              .select({ id: records.id })
              .from(records)
              .where(and(own, eq(records.revisedAt, revision.revisedAt))),
          ),
        ),
      ),
  ]);
  if (edited) return edited;
  await readRecord(db, user, id);
  throw new ProtocolError(
    "The client copy of this cipher is out of date. Resync the client and try again.",
  );
}
