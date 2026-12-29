import { and, eq, exists } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ownFolders } from "../access-rules";
import { revised } from "../db/revision";
import { folders, type StoredFolder, type User, users } from "../db/schema";
import { checkSize, type FolderContent } from "./content";
import { checkIds, isOneOf, notFound } from "./ids";
import { hasSameKey, insertWithSameKey, keyChanged, withSameKey } from "./user-key";

// The folders of a user in D1. Whoever calls this knows neither the tables nor the limits of D1, and need
// not think of the revision date of the user. What a request learns about an id is told in ids.ts.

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
  const [, updated] = await database.batch([
    insertWithSameKey(database, user, folders, [folder]),
    database.update(users).set(revision).where(withSameKey(user)).returning({ id: users.id }),
  ]);
  if (updated.length === 0) throw keyChanged();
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
  const [[edited], updated] = await database.batch([
    database
      .update(folders)
      .set({ content, ...revision })
      .where(and(ownFolders(user), eq(folders.id, id), hasSameKey(database, user)))
      .returning(),
    database.update(users).set(revision).where(withSameKey(user)).returning({ id: users.id }),
  ]);
  if (updated.length === 0) throw keyChanged();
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
