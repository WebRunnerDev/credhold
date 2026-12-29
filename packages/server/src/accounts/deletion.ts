import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Confirmation, confirmPassword } from "../auth/passwords";
import { type User, users } from "../db/schema";

/**
 * Deletes everything of the user in one statement, so all or nothing: every table with rows of a user
 * refers to `users` with ON DELETE CASCADE, and a new one must too. What stays is not the user's: the
 * email allowlist, and the counted attempts, which name nobody and are deleted by the nightly job.
 */
export async function deleteAccount(
  env: Env,
  user: User,
  confirmation: Confirmation,
): Promise<void> {
  await confirmPassword(env, user, confirmation);
  await drizzle(env.DB).delete(users).where(eq(users.id, user.id));
}
