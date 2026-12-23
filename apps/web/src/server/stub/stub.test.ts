import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendAndSettle } from "../../../test/send";

const EMAIL = "v2-argon2id-blob@test.bitwarden.com";
// What a client derives from the master password, from the same file of the SDK repo.
const MASTER_PASSWORD_HASH = "BHM6gZ/h/Ndc1vODKNwZsGRZ5jDLnW1rVpOedwR7CRQ=";

const send = (path: string, init?: RequestInit) =>
  sendAndSettle(path, init, { STUB_ACCOUNT: "true" });

const askForToken = (fields: Record<string, string>) =>
  send("/identity/connect/token", { method: "POST", body: new URLSearchParams(fields) });

const signIn = async (): Promise<Record<string, string>> => {
  const response = await askForToken({
    grant_type: "password",
    username: EMAIL,
    password: MASTER_PASSWORD_HASH,
  });
  expect(response.status).toBe(200);
  return response.json();
};

const unknownPaths = async () =>
  (await env.DB.prepare("SELECT path, method FROM unknown_paths").all()).results;

beforeEach(async () => {
  await env.DB.exec("DELETE FROM unknown_paths");
});

const stubRequests = [
  ["GET", "/api/config"],
  ["GET", "/api/now"],
  ["GET", "/api/version"],
  ["GET", "/api/devices/knowndevice"],
  ["GET", "/api/accounts/revision-date"],
  ["GET", "/api/sync"],
  ["POST", "/identity/accounts/prelogin"],
  ["POST", "/identity/accounts/prelogin/password"],
  ["POST", "/identity/connect/token"],
] as const;

describe.each([
  ["not set", {}],
  ["set to anything but true", { STUB_ACCOUNT: "false" }],
])("with the setting %s", (_, settings) => {
  it.each(stubRequests)("%s %s is an unknown path", async (method, path) => {
    const response = await sendAndSettle(path, { method }, settings);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Not found" });
    expect(await unknownPaths()).toEqual([{ path, method }]);
  });
});

describe("with the setting on", () => {
  it.each(stubRequests)("%s %s is a known path", async (method, path) => {
    const response = await send(path, { method });

    expect(response.status).not.toBe(404);
    expect(await unknownPaths()).toEqual([]);
  });

  it.each(["/identity/accounts/prelogin", "/identity/accounts/prelogin/password"])(
    "%s tells how to derive the keys",
    async (path) => {
      const response = await send(path, { method: "POST", body: JSON.stringify({ email: EMAIL }) });

      expect(await response.json()).toMatchObject({
        kdf: 1,
        kdfIterations: 6,
        kdfMemory: 32,
        kdfParallelism: 4,
        kdfSettings: { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 },
      });
    },
  );

  it("signs in with the master password hash and gives the wrapped keys", async () => {
    expect(await signIn()).toMatchObject({
      token_type: "Bearer",
      expires_in: 7200,
      Key: expect.stringMatching(/^2\./),
      PrivateKey: expect.stringMatching(/^7\./),
      AccountKeys: { signatureKeyPair: { wrappedSigningKey: expect.stringMatching(/^7\./) } },
      UserDecryptionOptions: { hasMasterPassword: true, masterPasswordUnlock: { salt: EMAIL } },
    });
  });

  it("reads the field names of the sign-in form in either letter case", async () => {
    const response = await askForToken({
      Grant_Type: "password",
      UserName: EMAIL.toUpperCase(),
      Password: MASTER_PASSWORD_HASH,
    });

    expect(response.status).toBe(200);
  });

  it.each([
    ["a wrong password", { username: EMAIL, password: "d3Jvbmc=" }],
    ["another email", { username: "alice@example.com", password: MASTER_PASSWORD_HASH }],
  ])("refuses %s the way Vaultwarden does", async (_, fields) => {
    const response = await askForToken({ grant_type: "password", ...fields });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorModel: { message: "Username or password is incorrect. Try again" },
    });
  });

  it.each([
    ["an unknown grant", { grant_type: "nope" }, 400],
    ["a wrong password", { grant_type: "password", username: EMAIL, password: "d3Jvbmc=" }, 400],
    ["a wrong refresh token", { grant_type: "refresh_token", refresh_token: "other" }, 400],
    [
      "a valid sign-in",
      { grant_type: "password", username: EMAIL, password: MASTER_PASSWORD_HASH },
      200,
    ],
  ])("takes a client id in any script with %s", async (_, fields, status) => {
    const response = await askForToken({ client_id: "ж", ...fields });

    expect(response.status).toBe(status);
  });

  it("exchanges its refresh token and refuses any other", async () => {
    const { refresh_token = "" } = await signIn();
    const refresh = (token: string) =>
      askForToken({ grant_type: "refresh_token", refresh_token: token });

    const accepted = await refresh(refresh_token);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ access_token: expect.any(String) });

    const refused = await refresh("other");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("gives the vault to a signed-in client only", async () => {
    const { access_token } = await signIn();
    const authorized = { headers: { Authorization: `Bearer ${access_token}` } };

    expect((await send("/api/sync")).status).toBe(401);
    expect((await send("/api/accounts/revision-date")).status).toBe(401);

    const sync = await send("/api/sync", authorized);
    expect(await sync.json()).toMatchObject({
      profile: { email: EMAIL },
      ciphers: [
        { id: "bc020600-0000-4000-8000-000000000000" },
        { id: "bc020601-0000-4000-8000-000000000000" },
      ],
      folders: [{ id: "bc030600-0000-4000-8000-000000000000" }],
      sends: [{ id: "bc040600-0000-4000-8000-000000000000" }],
    });
    const revisionDate = await send("/api/accounts/revision-date", authorized);
    expect(await revisionDate.json()).toBe(Date.parse("2024-06-15T12:30:00Z"));
  });
});
