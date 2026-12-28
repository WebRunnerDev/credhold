import { env } from "cloudflare:workers";
import { inspectRoutes } from "hono/dev";
import { beforeEach, describe, expect, it } from "vitest";
import { ACCESS_RULES } from "../src/server/access-rules";
import { app } from "../src/server/app";
import { revokeSession } from "../src/server/sessions";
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

// By the path and not by the rule, so that a wrong rule cannot take a route out of the test.
const recordRoutes = Object.keys(ACCESS_RULES).filter((route) => /\/ciphers\/:/.test(route));

describe("a record of another user", () => {
  it("is under the rule for records on every route with the id of one", () => {
    const underTheRule = rules.filter(([, rule]) => rule === "own record").map(([route]) => route);

    expect(underTheRule).toEqual(recordRoutes);
  });

  it.each(recordRoutes)("is the same as a missing one to %s", async (route) => {
    await register();
    await register((token) => v2Registration(token, BOB));
    const alice = (await signIn({ username: EMAIL })).access_token;
    const bob = (await signIn({ username: BOB })).access_token;
    const created = await callApi("/api/ciphers", alice, record);
    const own = await created.json<{ id: string }>();

    const ask = (id: string) =>
      Promise.all(
        requestsOf(route, id).map(async ({ method, path }) => {
          const body = method === "GET" ? undefined : { ...record, name: "of Bob" };
          const response = await callApi(path, bob, body, method);
          return { status: response.status, body: await response.text() };
        }),
      );

    const answers = await ask(own.id);

    expect(answers).toEqual(await ask(MISSING));
    for (const { status } of answers) expect(status).toBeGreaterThanOrEqual(400);
    expect(await (await callApi(`/api/ciphers/${own.id}`, alice)).json()).toEqual(own);
  });

  it("is in no list and no sync", async () => {
    await register();
    await register((token) => v2Registration(token, BOB));
    await callApi("/api/ciphers", (await signIn({ username: EMAIL })).access_token, record);
    const bob = (await signIn({ username: BOB })).access_token;

    expect(await (await callApi("/api/ciphers", bob)).json()).toMatchObject({ data: [] });
    expect(await (await callApi("/api/sync", bob)).json()).toMatchObject({ ciphers: [] });
  });
});
