import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
// Not the package's index, which would load the WASM of the SDK.
import { NEW_ACCOUNT_KDF } from "../../../packages/crypto/src/account";
import { EMAIL, messageOf, register, v2Registration } from "./accounts";
import { sendAndSettle } from "./send";

const prelogin = (body: object, path = "/identity/accounts/prelogin") =>
  sendAndSettle(path, { method: "POST", body: JSON.stringify(body) });

const kdfOf = async (email: string): Promise<Record<string, unknown>> => {
  const response = await prelogin({ email });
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

describe("a registered email", () => {
  it.each(["/identity/accounts/prelogin", "/identity/accounts/prelogin/password"])(
    "gets its KDF from %s, however it is typed",
    async (path) => {
      await register();

      for (const body of [{ email: EMAIL }, { Email: " ALICE@example.com " }]) {
        expect(await (await prelogin(body, path)).json()).toEqual(pbkdf2);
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

it("gives an unknown email the KDF that our web gives new accounts", async () => {
  await register();
  const { kdfType, iterations, memory, parallelism } = NEW_ACCOUNT_KDF;

  for (const email of ["nobody@example.com", " NOBODY@example.com ", "bob@example.com"]) {
    expect(await kdfOf(email)).toEqual({
      kdf: kdfType,
      kdfIterations: iterations,
      kdfMemory: memory,
      kdfParallelism: parallelism,
      kdfSettings: NEW_ACCOUNT_KDF,
      salt: null,
    });
  }
});

it("refuses a request without an email", async () => {
  const response = await prelogin({});

  expect(response.status).toBe(400);
  expect(await messageOf(response)).toContain("email");
});
