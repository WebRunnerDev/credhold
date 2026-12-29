import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { hashPassword } from "../auth/password-hash";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import type { Kdf } from "./account-data";
import { checkRewrapping, expectStored, type Rewrapping, storeRewrapping } from "./master-password";

/**
 * What our web gives new accounts: NEW_ACCOUNT_KDF in packages/crypto, which the server must not
 * import. So an unknown email looks like an account of our web. An account with any other KDF, as the
 * official clients create on this server, can be told from it.
 */
const UNKNOWN_EMAIL_KDF: Kdf = { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 };

/** The KDF to derive the master key with, asked before sign-in. */
export async function findKdf(db: D1Database, email: string): Promise<Kdf> {
  const user = await drizzle(db)
    .select({ unlock: users.masterPasswordUnlock })
    .from(users)
    .where(eq(users.email, email))
    .get();
  return user?.unlock.kdf ?? UNKNOWN_EMAIL_KDF;
}

/** The same master password under another KDF. The security stamp stays, so no session ends. */
export async function changeKdf(
  env: Env,
  user: User,
  address: string,
  change: Rewrapping,
): Promise<void> {
  await checkRewrapping(env, user, address, change);
  const { authenticationData, unlockData } = change;
  const passwordHash = await hashPassword(authenticationData.masterPasswordAuthenticationHash);
  expectStored(await storeRewrapping(drizzle(env.DB), user, passwordHash, unlockData));
}

/**
 * A client reports the id of the user key when sign-in did not give it one, as for the v1 accounts
 * that phones register. Only once: afterwards the id changes together with the key.
 */
export async function setUserKeyId(db: D1Database, user: User, userKeyId: string): Promise<void> {
  const unlock = users.masterPasswordUnlock;
  const updated = await drizzle(db)
    .update(users)
    .set({
      masterPasswordUnlock: sql`json_set(${unlock}, '$.containedKeyId', ${userKeyId})`,
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        sql`coalesce(json_extract(${unlock}, '$.containedKeyId'), '') = ''`,
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) throw new ProtocolError("User key id is already set.");
}
