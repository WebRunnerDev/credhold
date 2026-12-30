import { env } from "cloudflare:workers";
import { inspectRoutes } from "hono/dev";
import { beforeEach, describe, expect, it } from "vitest";
import { ACCESS_RULES } from "../src/access-rules";
import { app } from "../src/app";
import { revokeSession } from "../src/auth/sessions";
import { EMAIL, messageOf, register, v2Registration } from "./accounts";
import { sendAndSettle } from "./send";
import { callApi, claimsOf, DEVICE, signIn } from "./sign-in";

const BOB = "bob@example.com";
const MISSING = "bc020600-0000-4000-8000-000000000000";
const record = { type: 1, name: "encrypted-name", login: { username: "encrypted-username" } };

const CHOICE = /:\w+\{(\w[^{}]*)\}/;

/** The requests of a route: one for each choice in its path, with ids filled in. */
const requestsOf = (route: string, id = MISSING) => {
  const [method = "", pattern = ""] = route.split(" ");
  const path = pattern.replace(/:id(\{\[.*?\]\{\d+\}\})?/, id);
  const choices = path.match(CHOICE)?.[1]?.split("|") ?? [""];
  return choices.map((choice) => ({
    method,
    path: path.replace(CHOICE, choice).replace(/:\w+/g, "1"),
  }));
};

const rules = Object.entries(ACCESS_RULES);
const requestsUnder = (matches: (rule: string, route: string) => boolean) =>
  rules
    .filter(([route, rule]) => matches(rule, route))
    .flatMap(([route]) => requestsOf(route))
    .map(({ method, path }) => [method, path] as const);

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

it("the table has every route of the server, and no others", () => {
  const routes = inspectRoutes(app)
    // `use` registers for all methods, as `all` does, and only a handler from the latter is a route.
    .filter(({ method, isMiddleware }) => method !== "ALL" || !isMiddleware)
    .map(({ method, path }) => `${method} ${path}`);

  expect(Object.keys(ACCESS_RULES).sort()).toEqual([...new Set(routes)].sort());
});

describe.each(requestsUnder((rule) => rule === "anyone"))("%s %s", (method, path) => {
  it("is answered without a session token", async () => {
    const response = await sendAndSettle(path, { method });

    expect(response.status).not.toBe(401);
  });
});

describe.each(requestsUnder((rule) => rule !== "anyone"))("%s %s", (method, path) => {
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

const folder = { name: "encrypted-folder" };

/** Signs Alice in, who has a record in a folder, and Bob, who has nothing. */
const aliceAndBob = async () => {
  await register();
  await register((token) => v2Registration(token, BOB));
  const alice = (await signIn({ username: EMAIL })).access_token;
  const bob = (await signIn({ username: BOB })).access_token;
  const createFor = async (sessionToken: string, path: string, body: object) =>
    (await (await callApi(path, sessionToken, body)).json<{ id: string }>()).id;
  const folderId = await createFor(alice, "/api/folders", folder);
  const recordId = await createFor(alice, "/api/ciphers", { ...record, folderId, favorite: true });
  const vaultOf = async (sessionToken: string) => {
    const vault = await callApi("/api/sync?excludeDomains=true", sessionToken);
    const { ciphers, folders } = await vault.json<Record<string, unknown[]>>();
    return { ciphers, folders };
  };
  return { alice, bob, folderId, recordId, createFor, vaultOf };
};

// By the path and not by the rule, so that a wrong rule cannot take a route out of the test.
const routesOn = (paths: RegExp) => Object.keys(ACCESS_RULES).filter((route) => paths.test(route));

const RECORD_LIST_ROUTES = [
  "PUT /api/ciphers/move",
  "PUT /api/ciphers/delete",
  "PUT /api/ciphers/restore",
  "PUT /api/ciphers/archive",
  "PUT /api/ciphers/unarchive",
  "DELETE /api/ciphers",
];

// The last of each are the routes with the ids in the body.
describe.each([
  ["record", "recordId", routesOn(/\/ciphers\/:/), RECORD_LIST_ROUTES],
  ["folder", "folderId", routesOn(/\/folders\/:/), ["DELETE /api/folders"]],
] as const)("a %s of another user", (kind, idName, routes, listRoutes) => {
  it("is under its rule on every route with the id of one", () => {
    const underTheRule = rules.filter(([, rule]) => rule === `own ${kind}`).map(([route]) => route);

    expect(underTheRule.sort()).toEqual([...routes, ...listRoutes].sort());
  });

  it.each(routes)("is the same as a missing one to %s", async (route) => {
    const { alice, bob, [idName]: alices, vaultOf } = await aliceAndBob();
    const before = await vaultOf(alice);

    const ask = (id: string) =>
      Promise.all(
        requestsOf(route, id).map(async ({ method, path }) => {
          const change = { ...record, name: "of Bob", favorite: false, ids: [id] };
          const body = method === "GET" ? undefined : change;
          const response = await callApi(path, bob, body, method);
          return { status: response.status, body: await response.text() };
        }),
      );

    const answers = await ask(alices);

    expect(answers).toEqual(await ask(MISSING));
    for (const { status } of answers) expect(status).toBeGreaterThanOrEqual(400);
    expect(await vaultOf(alice)).toEqual(before);
  });

  it.each(listRoutes)(
    "among the ids of %s refuses the whole request, and nothing changes",
    async (route) => {
      const { alice, bob, [idName]: alices, createFor, vaultOf } = await aliceAndBob();
      const folderId = await createFor(bob, "/api/folders", folder);
      const recordId = await createFor(bob, "/api/ciphers", { ...record, folderId });
      const own = { folderId, recordId }[idName];
      const stateOf = async (sessionToken: string) => {
        const revisionDate = await callApi("/api/accounts/revision-date", sessionToken);
        return [await vaultOf(sessionToken), await revisionDate.json()];
      };
      const before = [await stateOf(alice), await stateOf(bob)];

      const [method = "", path = ""] = route.split(" ");
      for (const ids of [[alices], [own, alices], [own, MISSING, alices]]) {
        const response = await callApi(path, bob, { ids, folderId: null }, method);

        expect(response.status).toBe(404);
        expect(await messageOf(response)).toBe("Resource not found.");
      }

      expect([await stateOf(alice), await stateOf(bob)]).toEqual(before);
    },
  );
});

// That they refuse the ids of another user is in key-rotation.test.ts: they take the whole vault.
it("the routes with the whole vault in the body are under their rule", () => {
  const underTheRule = rules.filter(([, rule]) => rule === "own vault").map(([route]) => route);

  expect(underTheRule.sort()).toEqual(routesOn(/\/rotate-user-/).sort());
});

it("a record or a folder of another user is in no list and no sync", async () => {
  const { bob, vaultOf } = await aliceAndBob();

  expect(await (await callApi("/api/ciphers", bob)).json()).toMatchObject({ data: [] });
  expect(await (await callApi("/api/folders", bob)).json()).toMatchObject({ data: [] });
  expect(await vaultOf(bob)).toEqual({ ciphers: [], folders: [] });
});

describe("a folder of another user, to put a record in,", () => {
  it.each([
    ["POST", "/api/ciphers"],
    ["PUT", "/api/ciphers/:id"],
    ["PUT", "/api/ciphers/:id/partial"],
    ["PUT", "/api/ciphers/move"],
  ])("is refused by %s %s, and nothing changes", async (method, path) => {
    const { alice, bob, folderId, createFor, vaultOf } = await aliceAndBob();
    const id = await createFor(bob, "/api/ciphers", record);
    const before = [await vaultOf(alice), await vaultOf(bob)];

    const change = { ...record, name: "changed", favorite: true, ids: [id], folderId };
    const response = await callApi(path.replace(":id", id), bob, change, method);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("Invalid folder");
    expect([await vaultOf(alice), await vaultOf(bob)]).toEqual(before);
  });
});
