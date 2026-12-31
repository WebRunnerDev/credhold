import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { KdfType, type Registration } from "@credhold/crypto";
import { afterEach, describe, expect, it } from "vitest";
import { importVault, isWeakKdfRefusal, register } from "./server";

type Answer = { status?: number; body: unknown };
/** A list is given out one by one, and its last answer from then on. */
type Answers = Record<string, Answer | Answer[]>;

let stop = () => {};
afterEach(() => stop());

/** A server with set answers by path. */
async function serve(answers: Answers): Promise<string> {
  const server = createServer((request, response) => {
    const set = answers[String(request.url).split("?")[0] ?? ""];
    const answer = Array.isArray(set) ? (set.length > 1 ? set.shift() : set[0]) : set;
    const { status = 200, body } = answer ?? { status: 404, body: {} };
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  stop = () => server.close();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const registration = (iterations: number) =>
  ({
    email: "somebody@example.com",
    masterPasswordAuthentication: { masterPasswordAuthenticationHash: "hash" },
    masterPasswordUnlock: { kdf: { kdfType: KdfType.Pbkdf2, iterations } },
    accountKeys: { publicKeyEncryptionKeyPair: { wrappedPrivateKey: "2.x", publicKey: "x" } },
  }) as unknown as Registration;

describe("a registration that the server refuses", () => {
  async function isExpected(iterations: number, status: number, message: string) {
    const server = await serve({
      "/identity/accounts/register/send-verification-email": { body: "token" },
      "/identity/accounts/register/finish": { status, body: { errorModel: { message } } },
    });
    const refused = registration(iterations);
    const error = await register(server, refused).catch((reason) => reason);
    expect(error).toBeInstanceOf(Error);
    return isWeakKdfRefusal(error, refused.masterPasswordUnlock.kdf);
  }
  const credhold =
    "masterPasswordAuthentication.kdf.iterations: Too small: expected number to be >=600000";

  it.each([
    ["Credhold", credhold],
    ["Vaultwarden", "PBKDF2 KDF iterations must be at least 600000."],
  ])("is expected when %s names the iterations of a weak KDF", async (_, message) => {
    expect(await isExpected(5000, 400, message)).toBe(true);
  });

  it.each([
    [400, "Registration not allowed or user already exists"],
    [400, "Too many attempts"],
    [500, "Internal server error"],
    [500, "iterations"],
  ])("is a failure for a weak KDF too when it answers %i %s", async (status, message) => {
    expect(await isExpected(5000, status, message)).toBe(false);
  });

  it("is a failure when the KDF is strong enough", async () => {
    expect(await isExpected(600_000, 400, credhold)).toBe(false);
  });
});

describe("a registration over the limit on attempts", () => {
  const start = "/identity/accounts/register/send-verification-email";
  const finish = "/identity/accounts/register/finish";
  const refusal = (message: string) => ({ status: 400, body: { errorModel: { message } } });
  const tooMany = refusal("Too many attempts. Try again in 1 seconds.");

  it("waits as long as the server says, at either step, and goes on", async () => {
    const server = await serve({
      [start]: [tooMany, { body: "token" }],
      [finish]: [tooMany, { body: {} }],
    });
    const began = performance.now();
    await expect(register(server, registration(600_000))).resolves.toBeUndefined();
    expect(performance.now() - began).toBeGreaterThanOrEqual(1900);
  });

  it("does not try again after any other refusal", async () => {
    const server = await serve({ [start]: [refusal("Not allowed"), { body: "token" }] });
    await expect(register(server, registration(600_000))).rejects.toThrow("Not allowed");
  });

  it("gives up on a server that never lets it in", async () => {
    const never = refusal("Too many attempts. Try again in 0 seconds.");
    const server = await serve({ [start]: never });
    await expect(register(server, registration(600_000))).rejects.toThrow("Too many attempts");
  });
});

describe("the check of an imported vault", () => {
  const vault = {
    ciphers: [{ name: "2.a" }, { name: "2.b" }],
    folders: [{ name: "2.f" }],
    folderRelationships: [{ key: 1, value: 0 }],
  };
  async function importInto(ciphers: { folderId: string | null }[]) {
    const server = await serve({
      "/identity/connect/token": { body: { access_token: "token" } },
      "/api/ciphers/import": { body: {} },
      "/api/sync": { body: { ciphers, folders: [{ id: "f" }] } },
    });
    await importVault(server, registration(600_000), vault);
  }

  it("takes a vault whose records are in their folders", async () => {
    await expect(importInto([{ folderId: null }, { folderId: "f" }])).resolves.toBeUndefined();
  });

  it("refuses one whose records have lost their folders", async () => {
    await expect(importInto([{ folderId: null }, { folderId: null }])).rejects.toThrow(
      "Imported 2 records, 1 folders and 1 records in a folder, got 2, 1 and 0",
    );
  });

  it("refuses one with a record missing", async () => {
    await expect(importInto([{ folderId: "f" }])).rejects.toThrow("got 1, 1 and 1");
  });
});
