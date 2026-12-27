import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { revokeSession } from "../src/server/sessions";
import { messageOf, register } from "./accounts";
import { sendAndSettle } from "./send";
import { callApi, claimsOf, DEVICE, signIn } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

describe.each([
  ["GET", "/api/sync"],
  ["GET", "/api/settings/domains"],
  ["GET", "/api/accounts/revision-date"],
  ["GET", "/api/accounts/profile"],
  ["PUT", "/api/accounts/profile"],
  ["POST", "/api/accounts/profile"],
  ["GET", "/api/accounts/keys"],
  ["POST", "/api/accounts/kdf"],
  ["GET", "/api/sends"],
  ["POST", "/api/sends"],
  ["POST", "/api/sends/file/v2"],
  ["GET", "/api/sends/1"],
  ["PUT", "/api/sends/1"],
  ["DELETE", "/api/sends/1"],
  ["PUT", "/api/sends/1/remove-password"],
  ["POST", "/api/sends/1/file/2"],
  ["POST", "/api/ciphers/1/attachment"],
  ["POST", "/api/ciphers/1/attachment-admin"],
  ["POST", "/api/ciphers/1/attachment/v2"],
  ["GET", "/api/ciphers/1/attachment/2"],
  ["POST", "/api/ciphers/1/attachment/2"],
  ["DELETE", "/api/ciphers/1/attachment/2"],
  ["GET", "/api/ciphers/1/attachment/2/admin"],
  ["DELETE", "/api/ciphers/1/attachment/2/admin"],
  ["POST", "/api/ciphers/1/attachment/2/share"],
  ["POST", "/api/ciphers/1/attachment/2/delete"],
  ["POST", "/api/ciphers/1/attachment/2/delete-admin"],
])("%s %s", (method, path) => {
  it("is refused without a session token", async () => {
    const response = await sendAndSettle(path, { method });

    expect(response.status).toBe(401);
    expect(await messageOf(response)).toBe("Unauthorized");
  });

  it("is refused once the session is revoked", async () => {
    await register();
    const { access_token } = await signIn();
    await revokeSession(env.DB, { userId: claimsOf(access_token).sub, identifier: DEVICE });

    const response = await callApi(path, access_token, undefined, method);

    expect(response.status).toBe(401);
    expect(await messageOf(response)).toBe("Unauthorized");
  });
});
