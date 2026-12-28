import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { hashPassword, isOutdated, verifyPassword } from "./password-hash";

/**
 * The user with this email and password. An unknown email costs as much time as a wrong password and
 * is refused in the same words.
 */
export async function checkPassword(
  db: D1Database,
  email: string,
  clientHash: string,
): Promise<User> {
  const user = await drizzle(db).select().from(users).where(eq(users.email, email)).get();
  if (!user) await hashPassword(clientHash);
  if (!user || !(await verifyPassword(clientHash, user))) {
    throw new ProtocolError("Username or password is incorrect. Try again");
  }
  if (isOutdated(user)) {
    await drizzle(db)
      .update(users)
      .set(await hashPassword(clientHash))
      // Unless the password has been changed since it was read.
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)));
  }
  return user;
}

/** Asked again of a user who is signed in already. */
export async function confirmPassword(clientHash: string, user: User): Promise<void> {
  if (!(await verifyPassword(clientHash, user))) throw new ProtocolError("Invalid password");
}
