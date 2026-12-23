import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { sendAndSettle } from "./send";

const client = { "Bitwarden-Client-Name": "cli", "Bitwarden-Client-Version": "2026.11.2" };

const readLog = async () =>
  (await env.DB.prepare("SELECT * FROM unknown_paths ORDER BY path").all()).results;

beforeEach(async () => {
  await env.DB.exec("DELETE FROM unknown_paths");
});

it("records the path, the method and the client of a request the server does not know", async () => {
  const response = await sendAndSettle("/api/accounts/new-feature", {
    method: "PUT",
    headers: client,
  });

  expect(response.status).toBe(404);
  expect(await readLog()).toEqual([
    {
      path: "/api/accounts/new-feature",
      method: "PUT",
      client_name: "cli",
      client_version: "2026.11.2",
      last_seen_at: expect.any(Number),
    },
  ]);
});

it("keeps the body, the query string and every other header out of the log", async () => {
  // The notification hub gets the access token in the query string.
  await sendAndSettle("/notifications/hub?access_token=SECRET-query", {
    method: "POST",
    headers: {
      ...client,
      Authorization: "Bearer SECRET-authorization",
      Cookie: "session=SECRET-cookie",
      "X-Request-Email": "SECRET-email",
      "Device-Identifier": "SECRET-device",
      "User-Agent": "SECRET-agent",
    },
    body: JSON.stringify({ masterPasswordHash: "SECRET-body" }),
  });

  const log = await readLog();
  expect(log).toMatchObject([{ path: "/notifications/hub", method: "POST" }]);
  expect(JSON.stringify(log)).not.toContain("SECRET");
});

it.each([
  ["an id", "/api/ciphers/bc020600-0000-4000-8000-000000000000/new", "/api/ciphers/*/new"],
  ["the site of a record", "/icons/intranet/icon.png", "/icons/*"],
  ["an email", "/api/users/alice@example.com/keys", "/api/users/*/keys"],
  ["an encoded email", "/api/users/alice%40example.com", "/api/users/*"],
  ["the access id of a Send", "/api/sends/access/rg3iuoSxAkm2gqyxADRHmg", "/api/sends/access/*"],
  ["a number", "/api/two-factor/7", "/api/two-factor/*"],
  ["a long word", `/api/${"a".repeat(41)}`, "/api/*"],
])("replaces %s in the path", async (_, path, recorded) => {
  await sendAndSettle(path);

  expect(await readLog()).toMatchObject([{ path: recorded }]);
});

it.each([
  "/api/organizations/users/public-keys",
  "/api/ciphers/attachment/v2",
  "/api/ciphers/collections_v2",
  "/api/organizations/domain/sso/remove-2fa",
])("keeps the words of the protocol path %s", async (path) => {
  await sendAndSettle(path);

  expect(await readLog()).toMatchObject([{ path }]);
});

it("cuts a path that is too deep", async () => {
  await sendAndSettle(`/api${"/a".repeat(5000)}`);

  expect(await readLog()).toMatchObject([{ path: `/api${"/a".repeat(11)}/*` }]);
});

it.each([
  ["missing", { name: "", version: "" }],
  ["not those of a client", { name: "alice@example.com", version: "Bearer SECRET" }],
  ["too long", { name: "c".repeat(5000), version: `2026.${"1".repeat(5000)}` }],
])("does not record a client name and version that are %s", async (_, { name, version }) => {
  const headers = new Headers();
  if (name) headers.set("Bitwarden-Client-Name", name);
  if (version) headers.set("Bitwarden-Client-Version", version);

  await sendAndSettle("/api/nope", { headers });

  expect(await readLog()).toMatchObject([{ client_name: "*", client_version: "*" }]);
});

it("keeps one row for a repeated request and one for each client version", async () => {
  await sendAndSettle("/notifications/hub", { headers: client });
  await sendAndSettle("/notifications/hub", { headers: client });
  await sendAndSettle("/notifications/hub", {
    headers: { ...client, "Bitwarden-Client-Version": "2026.12.0" },
  });

  expect(await readLog()).toMatchObject([
    { client_version: "2026.11.2" },
    { client_version: "2026.12.0" },
  ]);
});

it("notes at most once an hour that a request came again", async () => {
  const lastSeen = async () => (await readLog())[0]?.last_seen_at;
  const setLastSeen = (time: number) =>
    env.DB.prepare("UPDATE unknown_paths SET last_seen_at = ?").bind(time).run();
  await sendAndSettle("/api/nope");

  const recently = Date.now() - 50 * 60_000;
  await setLastSeen(recently);
  await sendAndSettle("/api/nope");
  expect(await lastSeen()).toBe(recently);

  const longAgo = Date.now() - 70 * 60_000;
  await setLastSeen(longAgo);
  await sendAndSettle("/api/nope");
  expect(await lastSeen()).toBeGreaterThan(recently);
});

it("stops adding rows at 1000 but still notes the requests it has", async () => {
  await env.DB.exec(
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO unknown_paths SELECT '/api/filler/' || i, 'GET', '*', '*', 0 FROM n",
  );

  const response = await sendAndSettle("/api/nope");
  expect(response.status).toBe(404);
  const log = await readLog();
  expect(log).toHaveLength(1000);
  expect(log.map(({ path }) => path)).not.toContain("/api/nope");

  await env.DB.exec("UPDATE unknown_paths SET path = '/api/known' WHERE path = '/api/filler/1'");
  await sendAndSettle("/api/known");
  const known = (await readLog()).find(({ path }) => path === "/api/known");
  expect(known?.last_seen_at).toBeGreaterThan(0);
});

it("answers as usual when the log cannot be written", async () => {
  await env.DB.exec("ALTER TABLE unknown_paths RENAME TO away");
  try {
    const response = await sendAndSettle("/api/nope");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Not found" });
  } finally {
    await env.DB.exec("ALTER TABLE away RENAME TO unknown_paths");
  }
});

it("records no request that the server answers", async () => {
  await sendAndSettle("/api/alive", { headers: client });
  await sendAndSettle("/credhold/v1/health", { headers: client });
  await sendAndSettle("/", { headers: client });

  expect(await readLog()).toEqual([]);
});
