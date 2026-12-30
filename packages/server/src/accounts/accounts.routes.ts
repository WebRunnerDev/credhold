import { type Context, Hono } from "hono";
import { z } from "zod";
import { readApiKey, rotateApiKey } from "../auth/api-key";
import { readConfirmation } from "../auth/confirmation";
import { type Confirmation, confirmPassword } from "../auth/passwords";
import { revokeAllSessions } from "../auth/sessions";
import { signedIn } from "../auth/signed-in";
import type { User } from "../db/schema";
import { limitBody, readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import {
  accountKeysAnswer,
  email,
  keyId,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  name,
  opaque,
  passwordHint,
} from "./account-data";
import { deleteAccount } from "./deletion";
import { changeEmail, checkEmailChange } from "./email-change";
import { changeKdf, setUserKeyId } from "./kdf";
import { changePassword } from "./master-password";
import { profileAnswer, setName } from "./profile";

// The answers follow Vaultwarden 1.38.0 (src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const smallBody = limitBody(16 * 1024);

/** What a signed-in user does with the account. */
export const accounts = new Hono<{ Bindings: Env }>();

accounts.get("/profile", signedIn, (c) => c.json(profileAnswer(c.var.session.user)));

const profileRequest = z.object({ name });

accounts.on(["PUT", "POST"], "/profile", signedIn, smallBody, async (c) => {
  const { name } = await readBody(c, profileRequest);
  return c.json(profileAnswer(await setName(c.env.DB, c.var.session.user, name)));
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

accounts.post("/verify-password", signedIn, smallBody, async (c) => {
  await confirmPassword(c.env, c.var.session.user, await readConfirmation(c));
  return c.json({ Object: "masterPasswordPolicy" });
});

/** Signs out everywhere, here too. */
accounts.post("/security-stamp", signedIn, smallBody, async (c) => {
  const { user } = c.var.session;
  await confirmPassword(c.env, user, await readConfirmation(c));
  await revokeAllSessions(c.env.DB, user.id);
  return c.body(null, 200);
});

/** The client adds the other half of the sign-in itself: the client id is `user.` and the user's id. */
const apiKeyAnswer = (user: User, apiKey: string) => ({
  apiKey,
  revisionDate: user.revisedAt.toISOString(),
  object: "apiKey",
});

accounts.post("/api-key", signedIn, smallBody, async (c) => {
  const { user } = c.var.session;
  return c.json(apiKeyAnswer(user, await readApiKey(c.env, user, await readConfirmation(c))));
});

accounts.post("/rotate-api-key", signedIn, smallBody, async (c) => {
  const { user } = c.var.session;
  return c.json(apiKeyAnswer(user, await rotateApiKey(c.env, user, await readConfirmation(c))));
});

const kdfRequest = z.object({
  masterPasswordHash: z.string(),
  authenticationData: masterPasswordAuthentication,
  unlockData: masterPasswordUnlock,
});

accounts.post("/kdf", signedIn, smallBody, async (c) => {
  const change = await readBody(c, kdfRequest);
  await changeKdf(c.env, c.var.session.user, clientAddress(c), change);
  return c.body(null, 200);
});

const passwordChangeRequest = kdfRequest.extend({ masterPasswordHint: passwordHint.nullish() });

accounts.post("/password", signedIn, smallBody, async (c) => {
  const { masterPasswordHint, ...change } = await readBody(c, passwordChangeRequest);
  await changePassword(c.env, c.var.session, clientAddress(c), {
    ...change,
    // The old hint is about the old password, so it does not stay when there is no new one.
    hint: masterPasswordHint || null,
  });
  return c.body(null, 200);
});

const emailTokenRequest = z.object({ masterPasswordHash: z.string(), newEmail: email });

/** `readConfirmation` for a body that has been read already. */
const confirmationOf = (c: Context, masterPasswordHash: string): Confirmation => ({
  clientHash: masterPasswordHash,
  address: clientAddress(c),
});

/**
 * The first step of a change of the email. The official server mails a code to the new address. No mail
 * is sent here, and this answer cannot tell the client so: it asks for the code all the same.
 */
accounts.post("/email-token", signedIn, smallBody, async (c) => {
  const { masterPasswordHash, newEmail } = await readBody(c, emailTokenRequest);
  const confirmation = confirmationOf(c, masterPasswordHash);
  await checkEmailChange(c.env, c.var.session.user, newEmail, confirmation);
  return c.body(null, 200);
});

/** The client sends the code as `token` too. Any will do, since nobody has been sent one. */
const emailRequest = emailTokenRequest.extend({ newMasterPasswordHash: opaque, key: opaque });

accounts.post("/email", signedIn, smallBody, async (c) => {
  const { masterPasswordHash, ...change } = await readBody(c, emailRequest);
  const confirmation = confirmationOf(c, masterPasswordHash);
  await changeEmail(c.env, c.var.session, confirmation, change);
  return c.body(null, 200);
});

accounts.delete("/", signedIn, smallBody, async (c) => {
  await deleteAccount(c.env, c.var.session.user, await readConfirmation(c));
  return c.body(null, 200);
});

const userKeyIdRequest = z.object({ userKeyId: keyId });

accounts.post("/key-management/user-key-id", signedIn, smallBody, async (c) => {
  const { userKeyId } = await readBody(c, userKeyIdRequest);
  await setUserKeyId(c.env.DB, c.var.session.user, userKeyId);
  return c.body(null, 200);
});
