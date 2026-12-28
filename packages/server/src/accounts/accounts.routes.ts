import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { z } from "zod";
import { hashPassword, verifyPassword } from "../auth/password-hash";
import { signedIn } from "../auth/sessions";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { limitBody, readBody } from "../http/body";
import { ProtocolError } from "../http/protocol-error";
import {
  accountKeysAnswer,
  findMismatch,
  keyId,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  name,
} from "./account-data";

// The answers follow Vaultwarden 1.38.0 (src/api/core/accounts.rs, src/db/models/user.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const smallBody = limitBody(16 * 1024);

/** What a signed-in user does with the account. */
export const accounts = new Hono<{ Bindings: Env }>();

export const profileAnswer = (user: User) => ({
  // Enabled. The others are for an invited and a disabled user.
  _status: 0,
  id: user.id,
  name: user.name ?? user.email,
  email: user.email,
  // As in the session token. No mail is sent, so there is nothing to verify the email with.
  emailVerified: true,
  premium: true,
  premiumFromOrganization: false,
  culture: "en-US",
  twoFactorEnabled: user.totpSecret !== null,
  key: user.masterPasswordUnlock.masterKeyWrappedUserKey,
  privateKey: user.accountKeys.publicKeyEncryptionKeyPair.wrappedPrivateKey,
  accountKeys: accountKeysAnswer(user.accountKeys),
  // Clients compare it with the one in the session token and sign out when it differs.
  securityStamp: user.securityStamp,
  organizations: [],
  organizationsNew: [],
  providers: [],
  providerOrganizations: [],
  forcePasswordReset: false,
  avatarColor: null,
  usesKeyConnector: false,
  creationDate: user.createdAt.toISOString(),
  object: "profile",
});

accounts.get("/profile", signedIn, (c) => c.json(profileAnswer(c.var.session.user)));

const profileRequest = z.object({ name });

accounts.on(["PUT", "POST"], "/profile", signedIn, smallBody, async (c) => {
  const { name } = await readBody(c, profileRequest);
  const user = await drizzle(c.env.DB)
    .update(users)
    .set({ name, ...revised() })
    .where(eq(users.id, c.var.session.user.id))
    .returning()
    .get();
  return c.json(profileAnswer(user));
});

accounts.get("/keys", signedIn, (c) => {
  const { masterPasswordUnlock, accountKeys } = c.var.session.user;
  const { publicKey, wrappedPrivateKey } = accountKeys.publicKeyEncryptionKeyPair;
  return c.json({
    key: masterPasswordUnlock.masterKeyWrappedUserKey,
    publicKey,
    privateKey: wrappedPrivateKey,
    accountKeys: accountKeysAnswer(accountKeys),
    object: "keys",
  });
});

/** In milliseconds. Clients ask for it before a sync, to skip one that would bring nothing new. */
accounts.get("/revision-date", signedIn, (c) => c.json(c.var.session.user.revisedAt.getTime()));

/** Asked again of a user who is signed in already. */
export async function confirmPassword(clientHash: string, user: User): Promise<void> {
  if (!(await verifyPassword(clientHash, user))) throw new ProtocolError("Invalid password");
}

accounts.post("/verify-password", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, z.object({ masterPasswordHash: z.string() }));
  await confirmPassword(masterPasswordHash, c.var.session.user);
  return c.json({ Object: "masterPasswordPolicy" });
});

const kdfRequest = z.object({
  masterPasswordHash: z.string(),
  authenticationData: masterPasswordAuthentication,
  unlockData: masterPasswordUnlock,
});

/**
 * The same master password under another KDF: another client hash, and the same user key wrapped
 * anew. The security stamp stays, so no session ends.
 */
accounts.post("/kdf", signedIn, smallBody, async (c) => {
  const { masterPasswordHash, authenticationData, unlockData } = await readBody(c, kdfRequest);
  const { user } = c.var.session;
  await confirmPassword(masterPasswordHash, user);
  const mismatch = findMismatch(authenticationData, unlockData, user.email);
  if (mismatch) throw new ProtocolError(mismatch);
  const knownKeyId = user.masterPasswordUnlock.containedKeyId;
  // Another key would make the whole vault unreadable. Older clients do not send the id.
  if (knownKeyId && unlockData.containedKeyId && unlockData.containedKeyId !== knownKeyId) {
    throw new ProtocolError("Invalid user key sent in master-password unlock data.");
  }

  const updated = await drizzle(c.env.DB)
    .update(users)
    .set({
      ...(await hashPassword(authenticationData.masterPasswordAuthenticationHash)),
      masterPasswordUnlock: {
        ...unlockData,
        containedKeyId: unlockData.containedKeyId || knownKeyId,
      },
      ...revised(),
    })
    .where(
      and(
        eq(users.id, user.id),
        // Unless the password, or the id of the key, has been changed since they were read.
        eq(users.passwordHash, user.passwordHash),
        sql`json_extract(${users.masterPasswordUnlock}, '$.containedKeyId') IS ${knownKeyId ?? null}`,
      ),
    )
    .returning({ id: users.id });
  if (updated.length === 0) {
    throw new ProtocolError("The account has been changed at the same time. Try again");
  }
  return c.body(null, 200);
});

const userKeyIdRequest = z.object({ userKeyId: keyId });

/**
 * A client reports the id of the user key when sign-in did not give it one, as for the v1 accounts
 * that phones register. Only once: afterwards the id changes together with the key.
 */
accounts.post("/key-management/user-key-id", signedIn, smallBody, async (c) => {
  const { userKeyId } = await readBody(c, userKeyIdRequest);
  const unlock = users.masterPasswordUnlock;
  const updated = await drizzle(c.env.DB)
    .update(users)
    .set({
      masterPasswordUnlock: sql`json_set(${unlock}, '$.containedKeyId', ${userKeyId})`,
      ...revised(),
    })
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
