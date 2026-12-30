import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { hashPassword } from "../auth/password-hash";
import { type Confirmation, confirmPassword } from "../auth/passwords";
import { endOtherSessions, type Session } from "../auth/sessions";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { expectStored, storeRewrapping } from "./master-password";
import { isAllowed } from "./registration";

// The behavior and the texts follow Vaultwarden 1.38.0 without mail (src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0. Unlike there, nothing is kept
// between the two steps: without mail the first one proves nothing, so the second checks it all again.

/** Refuses an email that the user cannot change to. */
export async function checkEmailChange(
  env: Env,
  user: User,
  newEmail: string,
  confirmation: Confirmation,
): Promise<void> {
  await confirmPassword(env, user, confirmation);
  // Before the other check, so that in the closed mode nobody can ask about just any address.
  if (!(await isAllowed(env, newEmail))) throw new ProtocolError("Email change is not allowed.");
  if ((await drizzle(env.DB).$count(users, eq(users.email, newEmail))) > 0) {
    throw new ProtocolError("Email already in use");
  }
}

interface EmailChange {
  newEmail: string;
  /** Of the same password: the email is the salt, so the hash and the wrapped key change with it. */
  newMasterPasswordHash: string;
  /** The same user key, wrapped anew. */
  key: string;
}

/** Changes the email. Every session ends but the one that made the change, as with the password. */
export async function changeEmail(
  env: Env,
  session: Session,
  confirmation: Confirmation,
  { newEmail, newMasterPasswordHash, key }: EmailChange,
): Promise<void> {
  const { user } = session;
  await checkEmailChange(env, user, newEmail, confirmation);
  const passwordHash = await hashPassword(newMasterPasswordHash);
  const unlock = { ...user.masterPasswordUnlock, salt: newEmail, masterKeyWrappedUserKey: key };
  const securityStamp = crypto.randomUUID();
  const database = drizzle(env.DB);
  const [updated] = await database.batch([
    storeRewrapping(database, user, passwordHash, unlock, { email: newEmail, securityStamp }),
    ...endOtherSessions(database, session, securityStamp),
  ]);
  expectStored(updated);
}
