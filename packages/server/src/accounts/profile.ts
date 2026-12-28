import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { revised } from "../db/revision";
import { type User, users } from "../db/schema";
import { accountKeysAnswer } from "./account-data";

// The answer follows Vaultwarden 1.38.0 (src/db/models/user.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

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

export const setName = (db: D1Database, user: User, name: string): Promise<User> =>
  drizzle(db)
    .update(users)
    .set({ name, ...revised() })
    .where(eq(users.id, user.id))
    .returning()
    .get();
