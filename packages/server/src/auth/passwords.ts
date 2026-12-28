import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type User, users } from "../db/schema";
import { limitGuesses, WrongGuess } from "./attempt-limit";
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
    throw new WrongGuess("Username or password is incorrect. Try again");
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

/** What a signed-in user confirms an action with, and the address it came from. */
export interface Confirmation {
  clientHash: string;
  address: string;
}

/**
 * Asked again of a user who is signed in already. Limited together with sign-in, or a stolen session
 * would be a way around that limit.
 */
export const confirmPassword = (
  env: Env,
  user: User,
  { clientHash, address }: Confirmation,
): Promise<void> =>
  limitGuesses(env, { email: user.email, address }, async () => {
    if (!(await verifyPassword(clientHash, user))) throw new WrongGuess("Invalid password");
  });
