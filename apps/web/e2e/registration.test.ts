import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPage } from "./loaded-files";
import { newClient, startServer } from "./server";
import { holdNext } from "./slow-network";

const server = startServer();
const FINISH = "/identity/accounts/register/finish";
const masterPassword = "correct horse battery staple";

let email: string;
beforeEach(async () => {
  email = `alice-${crypto.randomUUID()}@example.com`;
  await server.allow(email);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the page of registration", () => {
  it("loads the code that downloads the encryption, unlike the shell", async () => {
    const files = await loadPage(`${server.url()}/register`);

    const wasm = files
      .filter(({ type }) => type.includes("javascript"))
      .flatMap(({ text }) => text.match(/\/assets\/[\w.-]+\.wasm/g) ?? []);
    expect(new Set(wasm).size).toBe(1);
    const module = await fetch(server.url() + wasm[0]);
    expect(module.headers.get("Content-Type")).toBe("application/wasm");
    await module.body?.cancel();
  });
});

describe("a new master password", () => {
  it.each([
    ["elevenchars", "too-short"],
    // Eleven to the user, though JavaScript counts 22.
    ["🔥".repeat(11), "too-short"],
    ["qwerty123456", "easy-to-guess"],
    ["Password2026!", "easy-to-guess"],
    [masterPassword, "good"],
  ])("%s is %s", async (password, verdict) => {
    const client = newClient(server.url());
    expect(await client.judgeNewPassword({ email, masterPassword: password })).toBe(verdict);
  });

  it("is easy to guess when it is the email or the name", async () => {
    const client = newClient(server.url());
    const owner = { email: "zyxov@brelquon.example", name: "Quillon Vexmoor" };

    for (const password of ["zyxov@brelquon.example", "quillonvexmoor"]) {
      const verdict = await client.judgeNewPassword({ ...owner, masterPassword: password });
      expect(verdict, password).toBe("easy-to-guess");
    }
  });
});

describe("a registration that breaks off", () => {
  it("before the last request has created nothing", async () => {
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    const client = newClient(server.url());
    await expect(client.register({ email, masterPassword })).rejects.toMatchObject({
      code: "network",
    });

    vi.stubGlobal("fetch", send);
    await client.register({ email, masterPassword });
  });

  it("without the last answer says that the account may exist", async () => {
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const response = await send(url, init);
      if (new URL(url).pathname === FINISH) throw new TypeError("Failed to fetch");
      return response;
    });
    const client = newClient(server.url());
    await expect(client.register({ email, masterPassword })).rejects.toMatchObject({
      code: "registration-unconfirmed",
    });

    vi.stubGlobal("fetch", send);
    await expect(client.register({ email, masterPassword })).rejects.toMatchObject({
      code: "email-taken",
    });
    expect(await client.signIn({ email, masterPassword })).toMatchObject({ email });
  });

  it("because the user has left does not create the account", async () => {
    const client = newClient(server.url());
    const leaving = new AbortController();
    const start = holdNext("/identity/accounts/register/send-verification-email", "answer");
    const registering = expect(
      client.register({ email, masterPassword }, leaving.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    await start.reached;

    leaving.abort();
    start.release();
    await registering;

    await client.register({ email, masterPassword });
  });
});

describe("a server with few attempts left", () => {
  const strict = startServer({ RATE_LIMIT_BURST: "1" });

  it("is told from one that fails", async () => {
    await strict.allow(email);
    await expect(newClient(strict.url()).register({ email, masterPassword })).rejects.toMatchObject(
      { code: "too-many-attempts" },
    );
  });
});
