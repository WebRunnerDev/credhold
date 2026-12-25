import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { z } from "zod";
import { users } from "./db/schema";
import { verifyPassword } from "./password-hash";
import { limitBody, ProtocolError, readBody } from "./protocol";
import { signedIn } from "./sessions";

// The answers follow Vaultwarden 1.38.0 (src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const smallBody = limitBody(16 * 1024);

/** What a signed-in user does with the account. */
export const accounts = new Hono<{ Bindings: Env }>();

accounts.post("/verify-password", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, z.object({ masterPasswordHash: z.string() }));
  if (!(await verifyPassword(masterPasswordHash, c.var.session.user))) {
    throw new ProtocolError("Invalid password");
  }
  return c.json({ Object: "masterPasswordPolicy" });
});

const userKeyIdRequest = z.object({ userKeyId: z.string().regex(/^[0-9a-f]{32}$/) });

/**
 * A client reports the id of the user key when sign-in did not give it one, as for the v1 accounts
 * that phones register. Only once: afterwards the id changes together with the key.
 */
accounts.post("/key-management/user-key-id", signedIn, smallBody, async (c) => {
  const { userKeyId } = await readBody(c, userKeyIdRequest);
  const unlock = users.masterPasswordUnlock;
  const updated = await drizzle(c.env.DB)
    .update(users)
    .set({ masterPasswordUnlock: sql`json_set(${unlock}, '$.containedKeyId', ${userKeyId})` })
    .where(
      and(
        eq(users.id, c.var.session.user.id),
        sql`coalesce(json_extract(${unlock}, '$.containedKeyId'), '') = ''`,
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) throw new ProtocolError("User key id is already set.");
  return c.body(null, 200);
});
