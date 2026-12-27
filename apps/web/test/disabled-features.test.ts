import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { messageOf, register } from "./accounts";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, signIn } from "./sign-in";

// The statuses and the texts are those of Vaultwarden 1.38.0 with ENABLE_WEBSOCKET=false,
// DISABLE_ICON_DOWNLOAD=true, SENDS_ALLOWED=false and USER_ATTACHMENT_LIMIT=0. Except that adding
// or reading an attachment gets the attachment answer here even where Vaultwarden would first refuse
// the record.

const ID = "bc020600-0000-4000-8000-000000000000";

const loggedPaths = async () =>
  (await env.DB.prepare("SELECT path FROM unknown_paths").all()).results;

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM unknown_paths");
});

describe("the notification hub", () => {
  // Clients take any refusal for a lost connection and try again in a few minutes, without a message.
  it.each(["/notifications/hub?access_token=token", "/notifications/anonymous-hub?Token=token"])(
    "%s is not found, and that is not news for the unknown path log",
    async (path) => {
      const response = await sendAndSettle(path, { headers: { Upgrade: "websocket" } });

      expect(response.status).toBe(404);
      expect(await loggedPaths()).toEqual([]);
    },
  );
});

describe("the icon of a site", () => {
  it("is not found, which the client may remember for three days", async () => {
    const response = await sendAndSettle("/icons/example.com/icon.png");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("public, immutable, max-age=259200");
    expect(await loggedPaths()).toEqual([]);
  });
});

describe("Sends", () => {
  it("are an empty list", async () => {
    await register();

    const response = await callApi("/api/sends", (await signIn()).access_token);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [], object: "list", continuationToken: null });
  });

  it.each(["/api/sends", "/api/sends/file/v2"])("cannot be created by %s", async (path) => {
    await register();

    const response = await callApi(path, (await signIn()).access_token, { type: 0 });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe(
      "Due to an Enterprise Policy, you are only able to delete an existing Send.",
    );
  });

  it.each([
    ["GET", `/api/sends/${ID}`],
    ["PUT", `/api/sends/${ID}`],
    ["DELETE", `/api/sends/${ID}`],
    ["PUT", `/api/sends/${ID}/remove-password`],
    ["POST", `/api/sends/${ID}/file/${ID}`],
  ])("are not found by %s %s", async (method, path) => {
    await register();

    const response = await callApi(path, (await signIn()).access_token, undefined, method);

    expect(response.status).toBe(404);
    expect(await messageOf(response)).toBe("Resource not found.");
  });

  it("are not there for whoever opens a link to one", async () => {
    const response = await askForTokens({
      grant_type: "send_access",
      client_id: "send",
      scope: "api.send.access",
      send_id: "vAIGAAAAQACAAAAAAAAAAA",
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      kind: "expected_server",
      error: "invalid_grant",
      send_access_error_type: "send_id_invalid",
    });
  });
});

describe("attachments", () => {
  it.each([
    `/api/ciphers/${ID}/attachment/v2`,
    `/api/ciphers/${ID}/attachment`,
    `/api/ciphers/${ID}/attachment-admin`,
  ])("cannot be added by %s", async (path) => {
    await register();

    const response = await callApi(path, (await signIn()).access_token, { fileSize: 1 });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("Attachments are disabled");
  });

  it.each([
    ["GET", ""],
    ["GET", "/admin"],
    ["POST", ""],
    ["POST", "/share"],
    ["POST", "/delete"],
    ["POST", "/delete-admin"],
    ["DELETE", ""],
    ["DELETE", "/admin"],
  ])("do not exist for %s of one%s", async (method, action) => {
    await register();
    const path = `/api/ciphers/${ID}/attachment/0123456789abcdef${action}`;

    const response = await callApi(path, (await signIn()).access_token, undefined, method);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("Attachment doesn't exist");
  });
});
