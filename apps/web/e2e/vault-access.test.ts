import { setTimeout } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserStore, SESSION_KEY } from "../src/session/browser-store";
import { VaultAccess } from "../src/session/vault-access";
import { VaultClient } from "../src/vault-client/vault-client";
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
  vi.restoreAllMocks();
});

/** What an attempt waits for before its first request, in this order. */
type LoadingStep = "client" | "encryption" | "session";

/** Holds back one step of the loading until `release`. */
function hold(step: LoadingStep) {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  return {
    reached: reached.promise,
    release: released.resolve,
    before:
      <T>(ownStep: LoadingStep, work: () => Promise<T>) =>
      async () => {
        if (ownStep === step) {
          reached.resolve();
          await released.promise;
        }
        return work();
      },
  };
}

/** The storage of a browser, which tells the other tabs of a change, and the tabs over it. */
class Browser {
  readonly content = new Map<string, string>();
  readonly #tabs: { access: VaultAccess; channel: EventTarget }[] = [];

  open({
    serverUrl = server.url(),
    loading,
  }: {
    serverUrl?: string;
    loading?: ReturnType<typeof hold>;
  } = {}): VaultAccess {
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
    const makeClient = async () => {
      const client = newClient(serverUrl, { store, deviceId: store.deviceIdentifier() });
      if (loading) {
        client.prepare = loading.before("encryption", client.prepare.bind(client));
        store.load = loading.before("session", store.load.bind(store));
      }
      return client;
    };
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
      loadClient: loading ? loading.before("client", makeClient) : makeClient,
    });
    this.#tabs.push({ access, channel: own });
    return access;
  }
}

/** Every status that the page would show from now on. */
function statusesOf(access: VaultAccess) {
  const statuses: string[] = [];
  access.subscribe(() => statuses.push(statusOf(access)));
  return statuses;
}

const statusOf = (access: VaultAccess) => access.getState().status;

async function signedInTab(browser = new Browser()) {
  const tab = browser.open();
  expect(await tab.signIn({ email, masterPassword })).toBeUndefined();
  expect(tab.getState()).toMatchObject({ status: "unlocked", email, vault: { records: [] } });
  return { browser, tab };
}

/**
 * Notes every use of the places where a page can leave something, besides the storage that the store
 * is given here. Node.js lacks most of them.
 */
function watchOtherStorage() {
  const used: string[] = [];
  const note = (name: string) => {
    used.push(name);
    return undefined;
  };
  for (const name of ["localStorage", "sessionStorage", "indexedDB", "caches", "cookieStore"]) {
    const place = new Proxy({}, { get: () => note(name), set: () => !note(name) });
    vi.stubGlobal(name, place);
  }
  vi.stubGlobal("document", {
    get cookie() {
      return note("document.cookie") ?? "";
    },
    set cookie(_: string) {
      note("document.cookie");
    },
  });
  return used;
}

describe("the storage of the browser", () => {
  it("has the tokens, the email and the device after a sign-in and an unlock, and no key", async () => {
    const used = watchOtherStorage();
    const expectNoKeyIn = ({ content }: Browser) => {
      expect([...content.keys()].sort()).toEqual(["credhold.device", "credhold.session"]);
      expect(JSON.parse(content.get("credhold.session") ?? "")).toEqual({
        email,
        sessionToken: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
        refreshToken: expect.stringMatching(/^[\w-]{43}$/),
      });
      expect(content.get("credhold.device")).toMatch(/^[\da-f-]{36}$/);
      expect(used).toEqual([]);
    };

    const { browser } = await signedInTab();
    expectNoKeyIn(browser);

    const reloaded = browser.open();
    await reloaded.unlock(masterPassword);
    expect(statusOf(reloaded)).toBe("unlocked");
    expectNoKeyIn(browser);

    reloaded.lock();
    expectNoKeyIn(browser);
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

describe("a confirmation of the master password", () => {
  it("answers whether it is right, and the vault stays open", async () => {
    const { tab } = await signedInTab();

    expect(await tab.confirm("not the password")).toBe("wrong-master-password");
    expect(await tab.confirm(masterPassword)).toBe("confirmed");

    expect(statusOf(tab)).toBe("unlocked");
  });

  it("is not given when a lock falls into it", async () => {
    const { tab } = await signedInTab();

    const confirming = tab.confirm(masterPassword);
    tab.lock();

    expect(await confirming).toBe("stopped");
  });

  it("checks nothing before the page has shown that it does", async () => {
    const { tab } = await signedInTab();
    const checked = vi.spyOn(VaultClient.prototype, "confirm");
    const shown = Promise.withResolvers<void>();

    const confirming = tab.confirm(masterPassword, () => shown.promise);
    await setTimeout(50);
    expect(checked).not.toHaveBeenCalled();
    shown.resolve();

    expect(await confirming).toBe("confirmed");
    expect(checked).toHaveBeenCalledOnce();
  });

  it("is not given, and nothing is checked, when a lock falls into the wait for the page", async () => {
    const { tab } = await signedInTab();
    const checked = vi.spyOn(VaultClient.prototype, "confirm");
    const waiting = Promise.withResolvers<void>();
    const shown = Promise.withResolvers<void>();
    const confirming = tab.confirm(masterPassword, () => {
      waiting.resolve();
      return shown.promise;
    });
    await waiting.promise;

    tab.lock();
    // Even if the vault is open again by the time the page has shown it.
    await tab.unlock(masterPassword);
    shown.resolve();

    expect(await confirming).toBe("stopped");
    expect(checked).not.toHaveBeenCalled();
    expect(statusOf(tab)).toBe("unlocked");
  });
});

describe.each<LoadingStep>(["client", "encryption", "session"])(
  "an unlock that still waits for the %s",
  (step) => {
    /** A tab where the master password has just been sent, and another with the vault open. */
    async function unlockingTab() {
      const { browser, tab: other } = await signedInTab();
      const loading = hold(step);
      const tab = browser.open({ loading });
      const statuses = statusesOf(tab);
      const unlocking = tab.unlock(masterPassword);
      await loading.reached;
      return { other, tab, statuses, unlocking, release: loading.release };
    }

    it("opens the vault once that has come", async () => {
      const { statuses, unlocking, release } = await unlockingTab();

      release();

      expect(await unlocking).toBeUndefined();
      expect(statuses).toEqual(["unlocked"]);
    });

    it("is stopped by a lock in another tab, without a failure to show", async () => {
      const { other, tab, statuses, unlocking, release } = await unlockingTab();

      other.lock();
      release();

      expect(await unlocking).toBeUndefined();
      expect(statuses).toEqual([]);
      expect(await tab.unlock(masterPassword)).toBeUndefined();
      expect(statusOf(tab)).toBe("unlocked");
    });

    it("is stopped when the user leaves the page", async () => {
      const { tab, statuses, unlocking, release } = await unlockingTab();

      tab.leave();
      release();

      expect(await unlocking).toBeUndefined();
      expect(statuses).toEqual([]);
    });

    it("is stopped by a sign-out in another tab, even if the user signs in there again", async () => {
      const { other, tab, statuses, unlocking, release } = await unlockingTab();

      await other.signOut();
      await other.signIn({ email, masterPassword });
      release();

      expect(await unlocking).toBeUndefined();
      await vi.waitFor(() => expect(tab.getState()).toEqual({ status: "locked", email }));
      expect(statuses).not.toContain("unlocked");
    });
  },
);

describe("a tab that is still loading", () => {
  it.each<LoadingStep>(["client", "encryption"])(
    "shows a sign-out in another tab at once, while it waits for the %s",
    async (step) => {
      const { browser, tab: other } = await signedInTab();
      const loading = hold(step);
      const tab = browser.open({ loading });
      const unlocking = tab.unlock(masterPassword);
      await loading.reached;

      const signingOut = other.signOut();

      await vi.waitFor(() => expect(tab.getState()).toEqual({ status: "signed-out" }));
      loading.release();
      expect(await unlocking).toBeUndefined();
      await signingOut;
      expect(tab.getState()).toEqual({ status: "signed-out" });
    },
  );

  it("does not go on with a sign-in after another tab has signed in and locked", async () => {
    const browser = new Browser();
    const loading = hold("encryption");
    const tab = browser.open({ loading });
    const statuses = statusesOf(tab);
    const signingIn = tab.signIn({ email, masterPassword });
    await loading.reached;
    const { tab: other } = await signedInTab(browser);

    other.lock();
    loading.release();

    expect(await signingIn).toBeUndefined();
    expect(tab.getState()).toEqual({ status: "locked", email });
    expect(statuses).not.toContain("unlocked");
  });
});

describe("a sign-out", () => {
  it("stops an unlock that is under way in another tab", async () => {
    const { browser, tab } = await signedInTab();
    const other = browser.open();
    const statuses = statusesOf(other);
    const answer = holdNext("/api/sync", "answer");
    const unlocking = other.unlock(masterPassword);
    await answer.reached;

    await tab.signOut();
    answer.release();

    expect(await unlocking).toBeUndefined();
    await vi.waitFor(() => expect(other.getState()).toEqual({ status: "signed-out" }));
    expect(statuses).toEqual(["signed-out"]);
  });

  it("that the server does not hear of says nothing once the user signs in again", async () => {
    const { tab } = await signedInTab();
    const send = globalThis.fetch;
    const reached = Promise.withResolvers<void>();
    const failed = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (init?.method !== "DELETE") return send(url, init);
      reached.resolve();
      return failed.promise;
    });
    const signingOut = tab.signOut();
    await reached.promise;

    expect(await tab.signIn({ email, masterPassword: "not it" })).toBe("wrong-email-or-password");
    failed.reject(new TypeError("Failed to fetch"));
    await signingOut;

    expect(tab.getState()).toEqual({ status: "signed-out" });
  });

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
