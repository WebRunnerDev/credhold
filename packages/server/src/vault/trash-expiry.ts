import { inArray, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { revised } from "../db/revision";
import { records, users } from "../db/schema";

/** As on bitwarden.com, and as the official apps tell the user. Vaultwarden has no limit by default. */
const DAYS_IN_TRASH = 30;

/** Deletes for good the records of every user that have been in the trash for too long. */
export async function deleteExpiredTrash(db: D1Database, now: Date): Promise<void> {
  const database = drizzle(db);
  const expired = lte(
    records.deletedAt,
    new Date(now.getTime() - DAYS_IN_TRASH * 24 * 60 * 60 * 1000),
  );
  // The records go last: once they are deleted, `expired` no longer tells whose they were.
  await database.batch([
    database
      .update(users)
      .set(revised())
      .where(
        inArray(users.id, database.select({ id: records.userId }).from(records).where(expired)),
      ),
    database.delete(records).where(expired),
  ]);
}
