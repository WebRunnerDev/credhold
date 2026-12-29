import { and, eq, exists, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Confirmation, confirmPassword } from "../auth/passwords";
import { revised } from "../db/revision";
import { folders, records, type User, users } from "../db/schema";

/**
 * Deletes every record and folder that belongs to the user, those in the trash and the archive too.
 * By the owner and not by `ownRecords`: a record that the user may merely reach must never go this way.
 */
export async function purgeVault(env: Env, user: User, confirmation: Confirmation): Promise<void> {
  await confirmPassword(env, user, confirmation);
  const database = drizzle(env.DB);
  const usersRecords = eq(records.userId, user.id);
  const usersFolders = eq(folders.userId, user.id);
  await database.batch([
    database
      .update(users)
      .set(revised())
      .where(
        and(
          eq(users.id, user.id),
          or(
            exists(database.select({ id: records.id }).from(records).where(usersRecords)),
            exists(database.select({ id: folders.id }).from(folders).where(usersFolders)),
          ),
        ),
      ),
    database.delete(records).where(usersRecords),
    database.delete(folders).where(usersFolders),
  ]);
}
