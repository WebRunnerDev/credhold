import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserStore, SESSION_KEY } from "../src/session/browser-store";
import { VaultAccess } from "../src/session/vault-access";
import { newClient, startServer } from "./server";
import { holdNext } from "./slow-network";

const server = startServer();
const masterPassword = "correct horse battery staple";
const MINUTE = 60_000;

let email: string;
let page: EventTarget;
beforeEach(async () => {
  email = `alice-${crypto.randomUUID()}@example.com`;
  await server.allow(email);
  await newClient(server.url()).register({ email, masterPassword });
  page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The storage of a browser, which tells the other tabs of a change, and the tabs over it. */
class Browser {
  readonly content = new Map<string, string>();
  readonly #tabs: { access: VaultAccess; channel: EventTarget }[] = [];

  open({ serverUrl = server.url() } = {}): VaultAccess {
    const others = () => this.#tabs.filter(({ channel }) => channel !== own);
    const changed = (key: string) => {
      if (key === SESSION_KEY) for (const { access } of others()) void access.followStore();
    };
    const storage = {
      getItem: (key: string) => this.content.get(key) ?? null,
      setItem: (key: string, value: string) => {
        this.content.set(key, value);
        changed(key);
      },
      removeItem: (key: string) => {
        this.content.delete(key);
        changed(key);
      },
    };
    const own = new EventTarget();
    const store = new BrowserStore(() => storage);
    const access = new VaultAccess({
      store,
      tabs: {
        addEventListener: own.addEventListener.bind(own),
        postMessage: (data: unknown) => {
          for (const { channel } of others()) {
            channel.dispatchEvent(new MessageEvent("message", { data }));
          }
        },
      },
      loadClient: async () => newClient(serverUrl, { store, deviceId: store.deviceIdentifier() }),
    });
    this.#tabs.push({ access, channel: own });
    return access;
  }
}

const statusOf = (access: VaultAccess) => access.getState().status;

async function signedInTab(browser = new Browser()) {
  const tab = browser.open();
  expect(await tab.signIn({ email, masterPassword })).toBeUndefined();
  expect(tab.getState()).toMatchObject({ status: "unlocked", email, vault: { records: [] } });
  return { browser, tab };
}

describe("the storage of the browser", () => {
  it("has the tokens, the email and the device after a sign-in, and no key", async () => {
    const { browser } = await signedInTab();

    expect([...browser.content.keys()].sort()).toEqual(["credhold.device", "credhold.session"]);
    expect(JSON.parse(browser.content.get("credhold.session") ?? "")).toEqual({
      email,
      sessionToken: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
      refreshToken: expect.stringMatching(/^[\w-]{43}$/),
    });
    expect(browser.content.get("credhold.device")).toMatch(/^[\da-f-]{36}$/);
  });

  it("lets a reloaded page ask only for the master password", async () => {
    const { browser } = await signedInTab();

    const reloaded = browser.open();

    expect(reloaded.getState()).toEqual({ status: "locked", email });
    expect(await reloaded.unlock("not the password")).toBe("wrong-master-password");
    expect(statusOf(reloaded)).toBe("locked");
    expect(await reloaded.unlock(masterPassword)).toBeUndefined();
    expect(statusOf(reloaded)).toBe("unlocked");
  });

  it("that has something else in it begins with a sign-in", () => {
    for (const saved of ["nonsense", "null", '{"email":"alice@example.com"}']) {
      const browser = new Browser();
      browser.content.set(SESSION_KEY, saved);
      expect(browser.open().getState(), saved).toEqual({ status: "signed-out" });
    }
  });

  it("is not needed to open the vault", async () => {
    const store = new BrowserStore(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    const access = new VaultAccess({
      store,
      tabs: new EventTarget() as BroadcastChannel,
      loadClient: async () => newClient(server.url(), { store }),
    });

    await access.signIn({ email, masterPassword });
    await access.followStore();

    expect(statusOf(access)).toBe("unlocked");
  });
});

describe("a lock", () => {
  it("drops the vault at once, and in every tab", async () => {
    const { browser, tab } = await signedInTab();
    const other = browser.open();
    await other.unlock(masterPassword);

    tab.lock();

    expect(tab.getState()).toEqual({ status: "locked", email });
    expect(other.getState()).toEqual({ status: "locked", email });
    expect(await tab.unlock(masterPassword)).toBeUndefined();
    expect([statusOf(tab), statusOf(other)]).toEqual(["unlocked", "locked"]);
  });

  it("comes by itself after 15 minutes, only in the tab that was left", async () => {
    vi.useFakeTimers({ toFake: ["Date", "performance", "setInterval", "clearInterval"] });
    const { browser, tab } = await signedInTab();
    vi.advanceTimersByTime(10 * MINUTE);
    const other = browser.open();
    await other.unlock(masterPassword);

    vi.advanceTimersByTime(5 * MINUTE);

    expect(tab.getState()).toEqual({ status: "locked", email, notice: "idle" });
    expect(statusOf(other)).toBe("unlocked");
  });

  it("stops an unlock that is under way, without a failure to show", async () => {
    const { tab } = await signedInTab();
    tab.lock();
    const answer = holdNext("/api/sync", "answer");
    const unlocking = tab.unlock(masterPassword);
    await answer.reached;

    tab.lock();
    answer.release();

    expect(await unlocking).toBeUndefined();
    expect(statusOf(tab)).toBe("locked");
  });
});

describe("a sign-out", () => {
  it("takes every tab to the sign-in and ends the session on the server", async () => {
    const { browser, tab } = await signedInTab();
    const { sessionToken } = JSON.parse(browser.content.get(SESSION_KEY) ?? "");
    const other = browser.open();
    await other.unlock(masterPassword);

    const signingOut = tab.signOut();
    expect(tab.getState()).toEqual({ status: "signed-out" });
    expect(browser.content.has(SESSION_KEY)).toBe(false);
    await signingOut;

    await vi.waitFor(() => expect(other.getState()).toEqual({ status: "signed-out" }));
    expect(tab.getState()).toEqual({ status: "signed-out" });
    const headers = { Authorization: `Bearer ${sessionToken}` };
    expect((await fetch(`${server.url()}/api/sync`, { headers })).status).toBe(401);
  });

  it("works on a page that has just been opened and is still locked", async () => {
    const { browser } = await signedInTab();
    const { sessionToken } = JSON.parse(browser.content.get(SESSION_KEY) ?? "");
    const reloaded = browser.open();

    await reloaded.signOut();

    expect(reloaded.getState()).toEqual({ status: "signed-out" });
    const headers = { Authorization: `Bearer ${sessionToken}` };
    expect((await fetch(`${server.url()}/api/sync`, { headers })).status).toBe(401);
  });

  it("without a network still happens here, and says that the server was not told", async () => {
    const { browser } = await signedInTab();
    const offline = browser.open({ serverUrl: "http://127.0.0.1:9" });

    await offline.signOut();

    expect(offline.getState()).toEqual({ status: "signed-out", notice: "server-not-told" });
    expect(browser.content.has(SESSION_KEY)).toBe(false);
  });
});

describe("a session that is not there any more", () => {
  it("takes the unlock to the sign-in, with the email filled in", async () => {
    const { browser, tab } = await signedInTab();
    tab.lock();
    const elsewhere = newClient(server.url(), { deviceId: browser.content.get("credhold.device") });
    await elsewhere.signIn({ email, masterPassword });

    expect(await tab.unlock(masterPassword)).toBeUndefined();

    expect(tab.getState()).toEqual({ status: "signed-out", email, notice: "session-ended" });
    expect(browser.content.has(SESSION_KEY)).toBe(false);
  });

  it("gives way to that of another user who signs in in another tab", async () => {
    const { browser, tab } = await signedInTab();
    const bob = { email: `bob-${email}`, masterPassword: "the password of Bob" };
    await server.allow(bob.email);
    await newClient(server.url()).register(bob);
    await tab.signOut();
    const other = browser.open();

    await other.signIn(bob);

    await vi.waitFor(() => expect(tab.getState()).toEqual({ status: "locked", email: bob.email }));
    expect(await tab.unlock(masterPassword)).toBe("wrong-master-password");
    expect(await tab.unlock(bob.masterPassword)).toBeUndefined();
    expect(tab.getState()).toMatchObject({ status: "unlocked", email: bob.email });
  });
});

describe("a failure", () => {
  it("of the sign-in is told, and nobody is signed in", async () => {
    const browser = new Browser();
    const offline = browser.open({ serverUrl: "http://127.0.0.1:9" });

    expect(await offline.signIn({ email, masterPassword })).toBe("network");
    expect(await browser.open().signIn({ email, masterPassword: "not it" })).toBe(
      "wrong-email-or-password",
    );
    expect(statusOf(offline)).toBe("signed-out");
    expect(browser.content.has(SESSION_KEY)).toBe(false);
  });

  it("after the session has begun goes on with the unlock", async () => {
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      new URL(url).pathname === "/api/sync"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : send(url, init),
    );
    const tab = new Browser().open();

    expect(await tab.signIn({ email, masterPassword })).toBeUndefined();

    expect(tab.getState()).toEqual({ status: "locked", email, failure: "network" });
    vi.stubGlobal("fetch", send);
    expect(await tab.unlock(masterPassword)).toBeUndefined();
    expect(statusOf(tab)).toBe("unlocked");
  });
});
