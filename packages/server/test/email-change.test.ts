import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CLIENT_HASH,
  EMAIL,
  kdf,
  messageOf,
  register,
  v1Registration,
  v2Registration,
} from "./accounts";
import { codeFor, PROVIDER, signInWith, turnOn } from "./authenticator";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, passwordForm, refresh, signIn, type Tokens } from "./sign-in";

// The requests are those of bitwarden/clients: email-token.request.ts and email.request.ts of
// libs/common/src/auth/models/request.

const NEW_EMAIL = "alice@new.example.com";
const NEW_HASH = "bmV3LWNsaWVudC1oYXNo";
const BOB = "bob@example.com";
const PHONE = "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11";
const TAKEN = "Email already in use";
const NOT_ALLOWED = "Email change is not allowed.";

const change = {
  masterPasswordHash: CLIENT_HASH,
  newEmail: NEW_EMAIL,
  newMasterPasswordHash: NEW_HASH,
  key: "rewrapped-user-key",
  token: "123456",
};

let token: string;

const allow = (email: string) =>
  env.DB.prepare("INSERT INTO email_allowlist VALUES (?)").bind(email).run();

const post = (path: string, body: object, settings: Partial<Env> = {}, sessionToken = token) =>
  sendAndSettle(
    `/api/accounts/${path}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify(body),
    },
    settings,
  );

const done = async (response: Response) => {
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("");
};

const refused = async (response: Response, message: string) => {
  expect(response.status).toBe(400);
  expect(await messageOf(response)).toBe(message);
};

const signInAnew = (more: Record<string, string> = {}) =>
  signIn({ username: NEW_EMAIL, password: NEW_HASH, ...more });

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM email_allowlist");
  await register();
  token = (await signIn()).access_token;
  await allow(NEW_EMAIL);
});

it("signs in with the new email and password hash, and no longer with the old ones", async () => {
  const { masterPasswordHash, newEmail } = change;
  await done(await post("email-token", { masterPasswordHash, newEmail }));
  await done(await post("email", { ...change, newEmail: " Alice@New.example.com " }));

  const signedIn = await signInAnew();
  expect(signedIn).toMatchObject({
    Key: "rewrapped-user-key",
    UserDecryptionOptions: {
      masterPasswordUnlock: { masterKeyWrappedUserKey: "rewrapped-user-key", salt: NEW_EMAIL, kdf },
    },
  });
  const profile = await callApi("/api/accounts/profile", signedIn.access_token);
  expect(await profile.json()).toMatchObject({ email: NEW_EMAIL });
  for (const old of [{}, { username: NEW_EMAIL }, { password: NEW_HASH }]) {
    await refused(
      await askForTokens({ ...passwordForm, ...old }),
      "Username or password is incorrect. Try again",
    );
  }
});

it("ends the other sessions, and keeps the one that made the change", async () => {
  const phone = await signIn({ deviceIdentifier: PHONE });

  await done(await post("email", change));

  expect((await callApi("/api/accounts/profile", phone.access_token)).status).toBe(401);
  expect((await refresh(phone.refresh_token)).status).toBe(400);
  expect((await callApi("/api/accounts/profile", token)).status).toBe(200);
});

it("asks a remembered device for a code again", async () => {
  const key = await turnOn(token);
  const remembered = await signInWith(PROVIDER.authenticator, codeFor(key, 1), {
    twoFactorRemember: "1",
  });
  const { TwoFactorToken, access_token } = await remembered.json<Tokens>();
  await done(await post("email", change, {}, access_token));

  const response = await signInWith(PROVIDER.remember, String(TwoFactorToken), {
    username: NEW_EMAIL,
    password: NEW_HASH,
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ TwoFactorProviders: ["0"] });
});

describe.each(["email-token", "email"])("to %s", (step) => {
  it("an email that is not on the allowlist is refused, unless registration is open", async () => {
    const toOther = { ...change, newEmail: "alice@other.example.com" };

    await refused(await post(step, toOther, { REGISTRATION: "allowlist" }), NOT_ALLOWED);
    expect(await signIn({ deviceIdentifier: PHONE })).toMatchObject({ Key: "wrapped-user-key" });

    await done(await post(step, toOther, { REGISTRATION: "open" }));
  });

  it("the email of another user is refused", async () => {
    await register((emailToken) => v2Registration(emailToken, BOB));
    await allow(BOB);

    await refused(await post(step, { ...change, newEmail: BOB }), TAKEN);

    expect(await signIn({ username: BOB })).toMatchObject({ Key: "wrapped-user-key" });
    expect(await signIn({ deviceIdentifier: PHONE })).toMatchObject({ Key: "wrapped-user-key" });
  });

  it("the wrong password is refused, before anything is said about the email", async () => {
    const wrong = { ...change, masterPasswordHash: "d3Jvbmc=", newEmail: BOB };

    await refused(await post(step, wrong), "Invalid password");
  });
});

it("gives an email that two users take at once to one of them", async () => {
  await register((emailToken) => v2Registration(emailToken, BOB));
  const bob = (await signIn({ username: BOB })).access_token;

  const responses = await Promise.all([
    post("email", { ...change, key: "key-of-alice" }),
    post("email", { ...change, key: "key-of-bob" }, {}, bob),
  ]);

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
  const [winner, loser] =
    responses[0].status === 200 ? ["key-of-alice", BOB] : ["key-of-bob", EMAIL];
  expect(await signInAnew()).toMatchObject({ Key: winner });
  expect(await signIn({ username: loser })).toMatchObject({ Key: "wrapped-user-key" });
});

it("does not bring back the old user key when the keys are rotated at the same time", async () => {
  // A v1 account and no key ids in the request: nothing but the wrapped key tells the two keys apart.
  await env.DB.exec("DELETE FROM users");
  await register(v1Registration);
  token = (await signIn()).access_token;
  const { accountKeys } = v2Registration("");
  const rotation = {
    wrappedAccountCryptographicState: {
      ...accountKeys,
      publicKeyEncryptionKeyPair: {
        ...accountKeys.publicKeyEncryptionKeyPair,
        wrappedPrivateKey: "7.new-private-key",
      },
      signatureKeyPair: { ...accountKeys.signatureKeyPair, wrappedSigningKey: "7.new-signing-key" },
    },
    unlockData: {},
    accountData: { ciphers: [], folders: [] },
    unlockMethodData: {
      unlockMethod: 1,
      masterPasswordUnlockData: {
        kdf,
        salt: EMAIL,
        masterKeyWrappedUserKey: "new-user-key",
      },
    },
  };

  const [rotated, changed] = await Promise.all([
    post("key-management/rotate-user-keys", rotation),
    post("email", change),
  ]);

  expect([rotated.status, changed.status].sort()).toEqual([200, 400]);
  expect(await (rotated.status === 200 ? signIn() : signInAnew())).toMatchObject(
    rotated.status === 200
      ? { Key: "new-user-key", PrivateKey: "7.new-private-key" }
      : { Key: "rewrapped-user-key", PrivateKey: "wrapped-private-key" },
  );
});
