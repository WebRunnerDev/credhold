import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CLIENT_HASH,
  EMAIL,
  kdf,
  messageOf,
  register,
  toPascalCase,
  v1Registration,
  v2Registration,
} from "./accounts";
import { codeFor, PROVIDER, signInWith, turnOn } from "./authenticator";
import { askForTokens, callApi, passwordForm, refresh, signIn, type Tokens } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

const KEY_ID = v2Registration("").masterPasswordUnlock.containedKeyId;
const NEW_HASH = "bmV3LWNsaWVudC1oYXNo";
const OTHER_DEVICE = "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11";

/** PasswordRequest of bitwarden/clients, libs/common/src/auth/models/request/password.request.ts. */
const request = {
  masterPasswordHash: CLIENT_HASH,
  authenticationData: { kdf, masterPasswordAuthenticationHash: NEW_HASH, salt: EMAIL },
  unlockData: {
    kdf,
    masterKeyWrappedUserKey: "rewrapped-user-key",
    salt: EMAIL,
    containedKeyId: KEY_ID,
  },
  masterPasswordHint: "the new usual",
};

const change = (sessionToken: string, body: object = request) =>
  callApi("/api/accounts/password", sessionToken, body);

const statusWith = async (sessionToken: string) =>
  (await callApi("/api/accounts/profile", sessionToken)).status;

const expectAlive = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(200);
  const refreshed = await refresh(refresh_token);
  expect(refreshed.status).toBe(200);
  expect(await statusWith((await refreshed.json<Tokens>()).access_token)).toBe(200);
};

const expectOver = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(401);
  expect((await refresh(refresh_token)).status).toBe(400);
};

it.each([
  ["v1", v1Registration],
  ["v2", v2Registration],
])("signs a %s account in with the new password hash and wrapped key", async (_, registration) => {
  await register(registration);

  expect((await change((await signIn()).access_token)).status).toBe(200);

  expect(await signIn({ password: NEW_HASH })).toMatchObject({
    Key: "rewrapped-user-key",
    Kdf: 0,
    KdfIterations: 600_000,
    PrivateKey: "wrapped-private-key",
    UserDecryptionOptions: {
      masterPasswordUnlock: { masterKeyWrappedUserKey: "rewrapped-user-key", kdf, salt: EMAIL },
      userKeyId: KEY_ID,
    },
  });
});

it("stops the old password hash from signing in", async () => {
  await register();
  await change((await signIn()).access_token);

  const response = await askForTokens(passwordForm);

  expect(response.status).toBe(400);
  expect(await messageOf(response)).toBe("Username or password is incorrect. Try again");
});

it("ends the sessions of all other devices, and keeps the one that made the change", async () => {
  await register();
  const [own, other] = [await signIn(), await signIn({ deviceIdentifier: OTHER_DEVICE })];

  expect((await change(own.access_token)).status).toBe(200);

  await expectOver(other);
  await expectAlive(own);
});

it("ends no session of another user on the same devices", async () => {
  const BOB = "bob@example.com";
  await register();
  await register((token) => v2Registration(token, BOB));
  const bobs = [
    await signIn({ username: BOB }),
    await signIn({ username: BOB, deviceIdentifier: OTHER_DEVICE }),
  ];

  await change((await signIn()).access_token);

  for (const session of bobs) await expectAlive(session);
  expect(await signIn({ username: BOB })).toMatchObject({ Key: "wrapped-user-key" });
});

it("asks a remembered device for a code again", async () => {
  await register();
  const key = await turnOn((await signIn()).access_token);
  const remembered = await signInWith(PROVIDER.authenticator, codeFor(key, 1), {
    twoFactorRemember: "1",
  });
  const { TwoFactorToken, access_token } = await remembered.json<Tokens>();
  const withToken = (password: string) =>
    signInWith(PROVIDER.remember, String(TwoFactorToken), { password });
  expect((await withToken(CLIENT_HASH)).status).toBe(200);
  await change((await (await withToken(CLIENT_HASH)).json<Tokens>()).access_token);
  expect(await statusWith(access_token)).toBe(401);

  const response = await withToken(NEW_HASH);

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ TwoFactorProviders: ["0"] });
});

it("gives other clients the new wrapped key at the next sync", async () => {
  await register();
  const { access_token } = await signIn();
  const revisionDate = async () =>
    (await callApi("/api/accounts/revision-date", access_token)).json<number>();
  const before = await revisionDate();

  await change(access_token);

  expect(await revisionDate()).toBeGreaterThan(before);
  expect(await (await callApi("/api/sync", access_token)).json()).toMatchObject({
    profile: { key: "rewrapped-user-key" },
  });
});

it("reads field names in PascalCase", async () => {
  await register();

  const response = await change((await signIn()).access_token, toPascalCase(request) as object);

  expect(response.status).toBe(200);
  expect(await signIn({ password: NEW_HASH })).toMatchObject({ Key: "rewrapped-user-key" });
});

it("takes a request without the key id and the hint, as the phones send it", async () => {
  await register();
  const { unlockData, ...rest } = request;
  const body = {
    ...rest,
    masterPasswordHint: null,
    unlockData: { ...unlockData, containedKeyId: null },
  };

  expect((await change((await signIn()).access_token, body)).status).toBe(200);

  const { UserDecryptionOptions } = await signIn({ password: NEW_HASH });
  expect(UserDecryptionOptions).toMatchObject({ userKeyId: KEY_ID });
});

describe("a refusal changes nothing and ends no session", () => {
  const { authenticationData, unlockData } = request;
  const otherKdf = { kdfType: 0, iterations: 700_000 };

  it.each<[string, object, string]>([
    ["a wrong current password", { masterPasswordHash: "d3Jvbmc=" }, "Invalid password"],
    [
      "another KDF",
      {
        authenticationData: { ...authenticationData, kdf: otherKdf },
        unlockData: { ...unlockData, kdf: otherKdf },
      },
      "The KDF must stay the same",
    ],
    [
      "another salt",
      { unlockData: { ...unlockData, salt: "bob@example.com" } },
      "The salt must be the email",
    ],
    [
      "another user key",
      { unlockData: { ...unlockData, containedKeyId: "0123456789abcdef0123456789abcdef" } },
      "Invalid user key sent in master-password unlock data.",
    ],
    ["too long a hint", { masterPasswordHint: "a".repeat(51) }, "masterPasswordHint"],
    ["no new password hash", { authenticationData: undefined }, "authenticationData"],
    ["no wrapped user key", { unlockData: undefined }, "unlockData"],
  ])("for %s", async (_, wrong, message) => {
    await register();
    const [own, other] = [await signIn(), await signIn({ deviceIdentifier: OTHER_DEVICE })];

    const response = await change(own.access_token, { ...request, ...wrong });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain(message);
    await expectAlive(own);
    await expectAlive(other);
    expect(await signIn()).toMatchObject({ Key: "wrapped-user-key" });
  });
});

it("lets only one of two devices that change the password at once through", async () => {
  await register();
  const sessions = [await signIn(), await signIn({ deviceIdentifier: OTHER_DEVICE })];
  const hashes = ["Zmlyc3Q=", "c2Vjb25k"];

  const responses = await Promise.all(
    sessions.map(({ access_token }, index) =>
      change(access_token, {
        ...request,
        authenticationData: {
          ...request.authenticationData,
          masterPasswordAuthenticationHash: hashes[index],
        },
        unlockData: { ...request.unlockData, masterKeyWrappedUserKey: `key-of-${hashes[index]}` },
      }),
    ),
  );

  const winner = responses.findIndex(({ status }) => status === 200);
  expect(responses.filter(({ status }) => status === 200)).toHaveLength(1);
  await expectAlive(sessions[winner] as Tokens);
  await expectOver(sessions[1 - winner] as Tokens);
  const password = hashes[winner];
  expect(await signIn({ password })).toMatchObject({ Key: `key-of-${password}` });
});
