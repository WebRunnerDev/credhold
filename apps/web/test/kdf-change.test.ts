import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CLIENT_HASH,
  EMAIL,
  messageOf,
  register,
  toPascalCase,
  v1Registration,
  v2Registration,
} from "./accounts";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, passwordForm, refresh, signIn } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

const KEY_ID = v2Registration("").masterPasswordUnlock.containedKeyId;
const NEW_HASH = "bmV3LWNsaWVudC1oYXNo";
const argon2id = { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 };

/** What `change_kdf()` of the pinned SDK sends, taken from a real call. The ciphertext is made up. */
const request = (kdf: object = argon2id) => ({
  masterPasswordHash: CLIENT_HASH,
  authenticationData: { kdf, masterPasswordAuthenticationHash: NEW_HASH, salt: EMAIL },
  unlockData: {
    kdf,
    masterKeyWrappedUserKey: "rewrapped-user-key",
    salt: EMAIL,
    containedKeyId: KEY_ID,
  },
});

const change = (sessionToken: string, body: object) =>
  callApi("/api/accounts/kdf", sessionToken, body);

const prelogin = async () => {
  const response = await sendAndSettle("/identity/accounts/prelogin", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL }),
  });
  return response.json<{ kdfSettings: unknown }>();
};

it("gives the account the new KDF, password hash and wrapped key", async () => {
  await register();
  const { access_token } = await signIn();

  const response = await change(access_token, request());

  expect(response.status).toBe(200);
  expect((await prelogin()).kdfSettings).toEqual(argon2id);
  expect(await signIn({ password: NEW_HASH })).toMatchObject({
    Key: "rewrapped-user-key",
    Kdf: 1,
    KdfIterations: 6,
    KdfMemory: 32,
    KdfParallelism: 4,
    UserDecryptionOptions: {
      masterPasswordUnlock: {
        kdf: argon2id,
        salt: EMAIL,
        masterKeyWrappedUserKey: "rewrapped-user-key",
        containedKeyId: KEY_ID,
      },
      userKeyId: KEY_ID,
    },
  });
});

it("stops the old password hash from signing in", async () => {
  await register();
  expect((await change((await signIn()).access_token, request())).status).toBe(200);

  const response = await askForTokens(passwordForm);

  expect(response.status).toBe(400);
  expect(await messageOf(response)).toBe("Username or password is incorrect. Try again");
});

it("leaves the sessions of every device as they were", async () => {
  await register();
  const [own, other] = [await signIn(), await signIn({ deviceIdentifier: "another-device" })];

  expect((await change(own.access_token, request())).status).toBe(200);

  for (const { access_token, refresh_token } of [own, other]) {
    expect((await callApi("/api/accounts/profile", access_token)).status).toBe(200);
    expect((await refresh(refresh_token)).status).toBe(200);
  }
});

it("moves the revision date, so that other devices sync the new KDF and key", async () => {
  await register();
  const { access_token } = await signIn();
  const revisionDate = async () =>
    (await callApi("/api/accounts/revision-date", access_token)).json<number>();
  const before = await revisionDate();

  await change(access_token, request());

  expect(await revisionDate()).toBeGreaterThan(before);
  expect(await (await callApi("/api/sync", access_token)).json()).toMatchObject({
    profile: { key: "rewrapped-user-key" },
    userDecryption: { masterPasswordUnlock: { kdf: argon2id } },
  });
});

it.each([
  ["PBKDF2", { kdfType: 0, iterations: 700_000 }],
  ["Argon2id", { kdfType: 1, iterations: 3, memory: 64, parallelism: 2 }],
])("takes %s with parameters of the user's choice", async (_, kdf) => {
  await register();

  expect((await change((await signIn()).access_token, request(kdf))).status).toBe(200);

  expect((await prelogin()).kdfSettings).toEqual({ memory: null, parallelism: null, ...kdf });
});

it("reads field names in PascalCase", async () => {
  await register();
  const body = toPascalCase(request()) as object;

  expect((await change((await signIn()).access_token, body)).status).toBe(200);

  expect(await signIn({ password: NEW_HASH })).toMatchObject({ Key: "rewrapped-user-key", Kdf: 1 });
});

describe("the id of the user key", () => {
  const idAfter = async (containedKeyId: string | null) => {
    const { unlockData, ...rest } = request();
    const body = { ...rest, unlockData: { ...unlockData, containedKeyId } };
    expect((await change((await signIn()).access_token, body)).status).toBe(200);
    const { UserDecryptionOptions } = await signIn({ password: NEW_HASH });
    return (UserDecryptionOptions as { userKeyId?: string }).userKeyId;
  };

  it("stays when the client does not send it", async () => {
    await register();
    expect(await idAfter(null)).toBe(KEY_ID);
  });

  it("is taken from the client when the server has none", async () => {
    await register(v1Registration);
    expect(await idAfter(KEY_ID)).toBe(KEY_ID);
  });

  it.each(["", KEY_ID.toUpperCase(), `${KEY_ID}0`, "not-a-key-id"])(
    "is refused when it is '%s', and nothing changes",
    async (containedKeyId) => {
      await register(v1Registration);
      const { access_token } = await signIn();
      const { unlockData, ...rest } = request();

      const response = await change(access_token, {
        ...rest,
        unlockData: { ...unlockData, containedKeyId },
      });

      expect(response.status).toBe(400);
      expect(await messageOf(response)).toContain("containedKeyId");
      const after = await signIn();
      expect(after).toMatchObject({ Key: "wrapped-user-key", Kdf: 0 });
      expect(after.UserDecryptionOptions).not.toHaveProperty("userKeyId");
    },
  );

  it("is not lost when a client reports it at the same time", async () => {
    await register(v1Registration);
    const { access_token } = await signIn();
    const { unlockData, ...rest } = request();

    const [reported, changed] = await Promise.all([
      callApi("/api/accounts/key-management/user-key-id", access_token, { userKeyId: KEY_ID }),
      change(access_token, { ...rest, unlockData: { ...unlockData, containedKeyId: null } }),
    ]);

    expect(reported.status).toBe(200);
    const password = changed.status === 200 ? NEW_HASH : CLIENT_HASH;
    const { UserDecryptionOptions } = await signIn({ password });
    expect(UserDecryptionOptions).toMatchObject({ userKeyId: KEY_ID });
  });
});

it("keeps fields of the new unlock data that the server does not know", async () => {
  await register();
  const { unlockData, ...rest } = request();

  await change((await signIn()).access_token, {
    ...rest,
    unlockData: { ...unlockData, newField: 1 },
  });

  const { UserDecryptionOptions } = await signIn({ password: NEW_HASH });
  expect(UserDecryptionOptions).toMatchObject({ masterPasswordUnlock: { newField: 1 } });
});

describe("a refusal changes nothing", () => {
  const { authenticationData, unlockData } = request();

  it.each<[string, object, string]>([
    ["a wrong current password", { masterPasswordHash: "d3Jvbmc=" }, "Invalid password"],
    [
      "two different KDFs",
      { unlockData: { ...unlockData, kdf: { kdfType: 0, iterations: 600_000 } } },
      "The KDF of the password hash and of the user key must be the same",
    ],
    [
      "another salt of the password hash",
      { authenticationData: { ...authenticationData, salt: "bob@example.com" } },
      "The salt must be the email",
    ],
    [
      "another salt of the user key",
      { unlockData: { ...unlockData, salt: "bob@example.com" } },
      "The salt must be the email",
    ],
    [
      "another user key",
      { unlockData: { ...unlockData, containedKeyId: "0123456789abcdef0123456789abcdef" } },
      "Invalid user key sent in master-password unlock data.",
    ],
    ["too weak a KDF", request({ kdfType: 0, iterations: 599_999 }), "iterations"],
    ["Argon2id without memory", request({ ...argon2id, memory: null }), "memory"],
    ["Argon2id without parallelism", request({ ...argon2id, parallelism: null }), "parallelism"],
    ["no wrapped user key", { unlockData: { ...unlockData, masterKeyWrappedUserKey: "" } }, "Key"],
    ["no unlock data", { unlockData: undefined }, "unlockData"],
  ])("for %s", async (_, wrong, message) => {
    await register();
    const { access_token } = await signIn();

    const response = await change(access_token, { ...request(), ...wrong });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain(message);
    expect((await prelogin()).kdfSettings).toMatchObject({ kdfType: 0, iterations: 600_000 });
    expect(await signIn()).toMatchObject({ Key: "wrapped-user-key", Kdf: 0 });
  });
});

it("lets only one of two changes made at once with the same password through", async () => {
  await register();
  const { access_token } = await signIn();
  const requestOf = (name: string) => {
    const { authenticationData, unlockData, ...rest } = request();
    return {
      ...rest,
      authenticationData: { ...authenticationData, masterPasswordAuthenticationHash: name },
      unlockData: { ...unlockData, masterKeyWrappedUserKey: `key-of-${name}` },
    };
  };

  const names = ["first", "second"];
  const responses = await Promise.all(names.map((name) => change(access_token, requestOf(name))));

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
  const winner = names[responses.findIndex(({ status }) => status === 200)] as string;
  expect(await signIn({ password: winner })).toMatchObject({ Key: `key-of-${winner}` });
});
