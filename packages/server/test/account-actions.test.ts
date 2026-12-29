import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CLIENT_HASH, EMAIL, messageOf, register, v2Registration } from "./accounts";
import { sendAndSettle } from "./send";
import {
  askForTokens,
  callApi,
  claimsOf,
  passwordForm,
  refresh,
  signIn,
  type Tokens,
} from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM attempts");
});

const BOB = "bob@example.com";
const PHONE = { deviceIdentifier: "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11", deviceType: "0" };
const confirmed = { masterPasswordHash: CLIENT_HASH };

const statusWith = async (sessionToken: string) =>
  (await callApi("/api/devices", sessionToken)).status;

const expectOver = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(401);
  const refreshed = await refresh(refresh_token);
  expect(refreshed.status).toBe(400);
  expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" });
};

const expectAlive = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(200);
  expect((await refresh(refresh_token)).status).toBe(200);
};

const registerBob = () => register((token) => v2Registration(token, BOB));

describe("signing out everywhere", () => {
  const signOutEverywhere = (sessionToken: string, body: object = confirmed) =>
    callApi("/api/accounts/security-stamp", sessionToken, body);

  it("ends every session of the user, and none of another", async () => {
    await register();
    await registerBob();
    const [own, phone, bobs] = [
      await signIn(),
      await signIn(PHONE),
      await signIn({ username: BOB }),
    ];

    expect((await signOutEverywhere(own.access_token)).status).toBe(200);

    await expectOver(own);
    await expectOver(phone);
    await expectAlive(bobs);
    await expectAlive(await signIn());
  });

  it("gives the account another security stamp", async () => {
    await register();
    const stampOf = async (sessionToken: string) =>
      (
        await (
          await callApi("/api/accounts/profile", sessionToken)
        ).json<{ securityStamp: string }>()
      ).securityStamp;
    const { access_token } = await signIn();
    const before = await stampOf(access_token);

    await signOutEverywhere(access_token);

    expect(await stampOf((await signIn()).access_token)).not.toBe(before);
  });

  it.each([
    ["a wrong password", { masterPasswordHash: "d3Jvbmc=" }, "Invalid password"],
    ["a one-time code, which the server never sends,", { otp: "123456" }, "masterPasswordHash"],
  ])("is refused with %s, and no session ends", async (_, body, message) => {
    await register();
    const [own, phone] = [await signIn(), await signIn(PHONE)];

    const response = await signOutEverywhere(own.access_token, body);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain(message);
    await expectAlive(own);
    await expectAlive(phone);
  });
});

describe("deleting the account", () => {
  const remove = (sessionToken: string, body: object = confirmed) =>
    callApi("/api/accounts", sessionToken, body, "DELETE");

  /** Signs in, and puts a favorite record into a folder. */
  const openVault = async (username = EMAIL) => {
    const tokens = await signIn({ username });
    const create = async (path: string, body: object) =>
      (await (await callApi(path, tokens.access_token, body)).json<{ id: string }>()).id;
    const folderId = await create("/api/folders", { name: "encrypted-folder" });
    const record = { type: 1, name: "encrypted-name", login: {}, folderId, favorite: true };
    const recordId = await create("/api/ciphers", record);
    return { ...tokens, userId: claimsOf(tokens.access_token).sub as string, folderId, recordId };
  };

  const vaultOf = async (sessionToken: string) =>
    (await callApi("/api/sync?excludeDomains=true", sessionToken)).json();

  /** Everything in the database, whatever tables it has. */
  const dump = async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_*'",
    ).all<{ name: string }>();
    const tables = await env.DB.batch(
      results.map(({ name }) => env.DB.prepare(`SELECT * FROM "${name}"`)),
    );
    return JSON.stringify(tables.map((table) => table.results));
  };

  it("leaves nothing of the user, and everything of another", async () => {
    await register();
    await registerBob();
    const [own, bobs] = [await openVault(), await openVault(BOB)];
    const phone = await signIn(PHONE);
    await callApi("/api/accounts/api-key", own.access_token, confirmed);
    const before = await vaultOf(bobs.access_token);
    for (const id of [own.userId, own.folderId, own.recordId]) expect(await dump()).toContain(id);

    expect((await remove(own.access_token)).status).toBe(200);

    await expectOver(own);
    await expectOver(phone);
    const left = await dump();
    for (const id of [own.userId, own.folderId, own.recordId]) expect(left).not.toContain(id);
    expect(await vaultOf(bobs.access_token)).toEqual(before);
    await expectAlive(bobs);
  });

  it("lets the same email register again, with an empty vault", async () => {
    await register();
    const old = await openVault();
    await remove(old.access_token);
    expect((await askForTokens(passwordForm)).status).toBe(400);

    await register();

    const { access_token } = await signIn();
    expect(await vaultOf(access_token)).toMatchObject({ ciphers: [], folders: [] });
    await expectOver(old);
  });

  it.each([
    ["a wrong password", { masterPasswordHash: "d3Jvbmc=" }, "Invalid password"],
    ["a one-time code, which the server never sends,", { otp: "123456" }, "masterPasswordHash"],
    ["the id of another user and no password", { id: "bob", email: BOB }, "masterPasswordHash"],
  ])("is refused with %s, and nothing changes", async (_, body, message) => {
    await register();
    const own = await openVault();
    const before = await vaultOf(own.access_token);

    const response = await remove(own.access_token, body);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain(message);
    expect(await vaultOf(own.access_token)).toEqual(before);
    await expectAlive(own);
  });

  it("takes the password as the Android app names it", async () => {
    await register();
    const own = await signIn();

    const response = await remove(own.access_token, { MasterPasswordHash: CLIENT_HASH, otp: null });

    expect(response.status).toBe(200);
    await expectOver(own);
  });
});

it.each([
  ["POST", "security-stamp"],
  ["POST", "api-key"],
  ["POST", "rotate-api-key"],
  ["POST", "password"],
  ["DELETE", ""],
])("wrong passwords given to %s /api/accounts/%s use up the attempts", async (method, path) => {
  await register();
  const { access_token } = await signIn();
  const kdf = { kdfType: 0, iterations: 600_000 };
  const ask = () =>
    sendAndSettle(
      `/api/accounts/${path}`.replace(/\/$/, ""),
      {
        method,
        headers: { Authorization: `Bearer ${access_token}`, "CF-Connecting-IP": "192.0.2.1" },
        body: JSON.stringify({
          masterPasswordHash: "d3Jvbmc=",
          authenticationData: { kdf, salt: EMAIL, masterPasswordAuthenticationHash: "bmV3" },
          unlockData: { kdf, salt: EMAIL, masterKeyWrappedUserKey: "rewrapped-user-key" },
        }),
      },
      { RATE_LIMIT_BURST: 1 },
    );
  expect(await messageOf(await ask())).toBe("Invalid password");

  expect(await messageOf(await ask())).toMatch(/^Too many attempts/);
});
