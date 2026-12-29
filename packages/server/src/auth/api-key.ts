import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type User, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { type Confirmation, confirmPassword } from "./passwords";
import { seal, unseal } from "./sealed";
import { hashToken } from "./token-hash";
import { randomSecret } from "./totp";

// The key that the `bw` CLI signs in with instead of the master password. Like the recovery code it is
// stored twice: sealed to be shown again, and hashed to be checked, so that it signs in even when
// AUTH_SECRET has changed. It opens no vault: that still takes the master password.

/** The columns of `users` for an API key. */
const columnsFor = async (env: Env, userId: string, apiKey: string) => ({
  apiKey: await seal(env, "API key", userId, apiKey),
  apiKeyHash: await hashToken(apiKey),
});

/** The account can be deleted between the check of the session and the write. */
const accountIsGone = () => new ProtocolError("Unauthorized", 401);

/** Made when it is first asked for. */
export async function readApiKey(
  env: Env,
  user: User,
  confirmation: Confirmation,
): Promise<string> {
  await confirmPassword(env, user, confirmation);
  if (user.apiKey !== null) return unseal(env, "API key", user.id, user.apiKey);
  const { apiKey, apiKeyHash } = await columnsFor(env, user.id, randomSecret());
  const stored = await drizzle(env.DB)
    .update(users)
    .set({
      // Another request may have made one since the user was read.
      apiKey: sql`coalesce(${users.apiKey}, ${apiKey})`,
      apiKeyHash: sql`coalesce(${users.apiKeyHash}, ${apiKeyHash})`,
    })
    .where(eq(users.id, user.id))
    .returning({ apiKey: sql<string>`${users.apiKey}` })
    .get();
  if (!stored) throw accountIsGone();
  return unseal(env, "API key", user.id, stored.apiKey);
}

/** The old key stops working at once, and so do the sessions that began with it. */
export async function rotateApiKey(
  env: Env,
  user: User,
  confirmation: Confirmation,
): Promise<string> {
  await confirmPassword(env, user, confirmation);
  const apiKey = randomSecret();
  const stored = await drizzle(env.DB)
    .update(users)
    .set(await columnsFor(env, user.id, apiKey))
    .where(eq(users.id, user.id))
    .returning({ id: users.id })
    .get();
  if (!stored) throw accountIsGone();
  return apiKey;
}

/**
 * The user with this client id, `user.<id>`, and API key. Not under the limit on attempts: the key
 * cannot be guessed, and a script with an old one would use up the attempts of its owner's address.
 */
export async function checkApiKey(db: D1Database, clientId: string, apiKey: string): Promise<User> {
  const [, userId = ""] = clientId.match(/^user\.(.+)$/) ?? [];
  const user = await drizzle(db)
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.apiKeyHash, await hashToken(apiKey))))
    .get();
  if (!user) {
    throw new ProtocolError(
      "client_id or client_secret is incorrect. Try again.",
      400,
      "invalid_client",
    );
  }
  return user;
}
