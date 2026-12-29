import { Hono } from "hono";
import { z } from "zod";
import { confirmPassword } from "../auth/passwords";
import { signedIn } from "../auth/signed-in";
import { limitBody, readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import {
  accountKeysAnswer,
  keyId,
  masterPasswordAuthentication,
  masterPasswordUnlock,
  name,
  passwordHint,
} from "./account-data";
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
  const { masterPasswordHash } = await readBody(c, z.object({ masterPasswordHash: z.string() }));
  await confirmPassword(c.env, c.var.session.user, {
    clientHash: masterPasswordHash,
    address: clientAddress(c),
  });
  return c.json({ Object: "masterPasswordPolicy" });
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

const userKeyIdRequest = z.object({ userKeyId: keyId });

accounts.post("/key-management/user-key-id", signedIn, smallBody, async (c) => {
  const { userKeyId } = await readBody(c, userKeyIdRequest);
  await setUserKeyId(c.env.DB, c.var.session.user, userKeyId);
  return c.body(null, 200);
});
