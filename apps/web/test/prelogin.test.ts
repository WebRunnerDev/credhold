import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL, messageOf, register, v2Registration } from "./accounts";
import { sendAndSettle } from "./send";

const prelogin = (body: object, settings?: Partial<Env>, path = "/identity/accounts/prelogin") =>
  sendAndSettle(path, { method: "POST", body: JSON.stringify(body) }, settings);

const kdfOf = async (email: string, settings?: Partial<Env>): Promise<Record<string, unknown>> => {
  const response = await prelogin({ email }, settings);
  expect(response.status).toBe(200);
  return response.json();
};

const pbkdf2 = {
  kdf: 0,
  kdfIterations: 600_000,
  kdfMemory: null,
  kdfParallelism: null,
  kdfSettings: { kdfType: 0, iterations: 600_000, memory: null, parallelism: null },
  salt: null,
};
const argon2id = {
  kdf: 1,
  kdfIterations: 6,
  kdfMemory: 32,
  kdfParallelism: 4,
  kdfSettings: { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 },
  salt: null,
};

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a registered email", () => {
  it.each(["/identity/accounts/prelogin", "/identity/accounts/prelogin/password"])(
    "gets its KDF from %s, however it is typed",
    async (path) => {
      await register();

      for (const body of [{ email: EMAIL }, { Email: " ALICE@example.com " }]) {
        expect(await (await prelogin(body, {}, path)).json()).toEqual(pbkdf2);
      }
    },
  );

  it("gets the KDF it was registered with, without the fields the server does not know", async () => {
    const kdf = { kdfType: 1, iterations: 6, memory: 32, parallelism: 4, newInKdf: true };
    const { masterPasswordAuthentication, masterPasswordUnlock } = v2Registration("");
    await register(v2Registration, {
      masterPasswordAuthentication: { ...masterPasswordAuthentication, kdf },
      masterPasswordUnlock: { ...masterPasswordUnlock, kdf },
    });

    expect(await kdfOf(EMAIL)).toEqual(argon2id);
  });
});

describe("an unknown email", () => {
  const emails = Array.from({ length: 40 }, (_, i) => `nobody-${i}@example.com`);
  const kdfsOf = async (settings?: Partial<Env>) => {
    const kdfs = [];
    for (const email of emails) kdfs.push(await kdfOf(email, settings));
    return kdfs;
  };

  it("gets a KDF that new accounts have, and the same one every time", async () => {
    const kdfs = await kdfsOf();

    expect(kdfs).toContainEqual(pbkdf2);
    expect(kdfs).toContainEqual(argon2id);
    for (const kdf of kdfs) expect([pbkdf2, argon2id]).toContainEqual(kdf);
    expect(await kdfsOf()).toEqual(kdfs);
    expect(await kdfOf(" NOBODY-0@example.com ")).toEqual(kdfs[0]);
  });

  it("gets one that cannot be computed without the secret of the server", async () => {
    const other = await kdfsOf({ AUTH_SECRET: "another-secret-of-a-sufficient-length" });

    expect(other).not.toEqual(await kdfsOf());
  });
});

it("refuses a request without an email", async () => {
  const response = await prelogin({});

  expect(response.status).toBe(400);
  expect(await messageOf(response)).toContain("email");
});

describe("without a usable secret", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["too short", "x".repeat(31)],
  ])("answers no one when it is %s, and says so in the console", async (_, AUTH_SECRET) => {
    await register();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const email of [EMAIL, "bob@example.com"]) {
      const response = await prelogin({ email }, { AUTH_SECRET });
      expect(response.status).toBe(500);
      expect(await messageOf(response)).toBe("Internal server error");
    }
    expect(String(log.mock.calls[0]?.[1])).toContain("AUTH_SECRET");
  });
});
