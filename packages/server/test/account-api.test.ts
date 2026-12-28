import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CLIENT_HASH, messageOf, register, v1Registration } from "./accounts";
import { sendAndSettle } from "./send";
import { callApi, signIn } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

it.each(["/api/accounts/verify-password", "/api/accounts/key-management/user-key-id"])(
  "%s is refused without a session",
  async (path) => {
    expect((await sendAndSettle(path, { method: "POST", body: "{}" })).status).toBe(401);
  },
);

describe("checking the master password", () => {
  const check = async (body: object) => {
    await register();
    return callApi("/api/accounts/verify-password", (await signIn()).access_token, body);
  };

  it.each(["masterPasswordHash", "MasterPasswordHash"])("accepts the right %s", async (name) => {
    const response = await check({ [name]: CLIENT_HASH });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ Object: "masterPasswordPolicy" });
  });

  it("refuses a wrong one without signing the client out", async () => {
    const response = await check({ masterPasswordHash: "d3Jvbmc=" });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("Invalid password");
  });
});

describe("the id of the user key", () => {
  const ID = "0123456789abcdef0123456789abcdef";
  const report = async (body: object) =>
    callApi("/api/accounts/key-management/user-key-id", (await signIn()).access_token, body);
  const idAtSignIn = async () =>
    ((await signIn()).UserDecryptionOptions as { userKeyId?: string }).userKeyId;

  it.each(["userKeyId", "UserKeyId"])("is taken as %s when the server has none", async (name) => {
    await register(v1Registration);

    expect((await report({ [name]: ID })).status).toBe(200);

    expect(await idAtSignIn()).toBe(ID);
    expect(await signIn()).toMatchObject({ Key: "wrapped-user-key" });
  });

  it("is refused when the server has one", async () => {
    await register();
    const before = await idAtSignIn();

    const response = await report({ userKeyId: ID });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("User key id is already set.");
    expect(await idAtSignIn()).toBe(before);
  });

  it.each(["", ID.toUpperCase(), `${ID}0`])("is refused when it is '%s'", async (userKeyId) => {
    await register(v1Registration);

    expect((await report({ userKeyId })).status).toBe(400);
    expect(await idAtSignIn()).toBeUndefined();
  });
});
