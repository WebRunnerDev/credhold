import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type User, users } from "../db/schema";

/**
 * Deletes everything of the user in one statement, so all or nothing: every table with rows of a user
 * refers to `users` with ON DELETE CASCADE, and a new one must too. What stays is not the user's: the
 * email allowlist, and the counted attempts, which name nobody and are deleted by the nightly job.
 */
export async function deleteAccount(db: D1Database, user: User): Promise<void> {
  await drizzle(db).delete(users).where(eq(users.id, user.id));
}
