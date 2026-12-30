import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDraft, newDraft } from "../src/record-form/draft";
import { SESSION_KEY } from "../src/session/browser-store";
import type { VaultAccess } from "../src/session/vault-access";
import { Browser } from "./browser";
import { newClient, startServer } from "./server";
import { holdNext } from "./slow-network";

const server = startServer();
const masterPassword = "correct horse battery staple";
const MINUTE = 60_000;
const draft = { name: "Mail", password: "typed-and-not-saved" };

let email: string;
let page: EventTarget;
beforeEach(async () => {
  email = await register("alice");
  page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function register(name: string) {
  const address = `${name}-${crypto.randomUUID()}@example.com`;
  await server.allow(address);
  await newClient(server.url()).register({ email: address, masterPassword });
  return address;
}

/** A tab with the vault open and this in its form. */
async function writingTab(browser = new Browser(server.url())) {
  const tab = browser.open();
  await tab.signIn({ email, masterPassword });
  const close = tab.followDraft(() => draft);
  return { browser, tab, close };
}

/** What the page of the vault finds when it appears, and takes. */
function takenFrom(tab: VaultAccess) {
  const { restored } = tab;
  tab.forgetRestored();
  return restored;
}

const noteOf = (name: string) => {
  const fresh = newDraft(2);
  return applyDraft({ ...fresh, values: { ...fresh.values, name } });
};

describe("unsaved changes at a lock", () => {
  it("come back after the unlock, once, and nothing readable is left meanwhile", async () => {
    const { browser, tab, close } = await writingTab();

    tab.lock();
    close();

    expect(tab.getState()).toEqual({ status: "locked", email, hasDraft: true });
    expect(tab.restored).toBeUndefined();
    expect(JSON.stringify([...browser.content])).not.toContain("typed");
    await tab.unlock(masterPassword);
    expect(takenFrom(tab)).toEqual({ draft });
    tab.lock();
    expect(tab.getState()).toEqual({ status: "locked", email });
    await tab.unlock(masterPassword);
    expect(tab.restored).toBeUndefined();
  });

  it("are kept when the vault locks itself, from another tab, or as the page is left", async () => {
    vi.useFakeTimers({ toFake: ["Date", "performance", "setInterval", "clearInterval"] });
    const { browser, tab } = await writingTab();
    const other = browser.open();
    for (const lock of [
      () => vi.advanceTimersByTime(15 * MINUTE),
      () => other.lock(),
      () => tab.leave(),
    ]) {
      lock();
      expect(tab.getState()).toMatchObject({ status: "locked", hasDraft: true });
      await tab.unlock(masterPassword);
      expect(takenFrom(tab)).toEqual({ draft });
      tab.followDraft(() => draft);
    }
  });

  it("outlive a wrong master password, and a lock before the page has taken them", async () => {
    const { tab, close } = await writingTab();
    tab.lock();
    close();

    expect(await tab.unlock("not it")).toBe("wrong-master-password");
    await tab.unlock(masterPassword);
    tab.lock();
    await tab.unlock(masterPassword);

    expect(takenFrom(tab)).toEqual({ draft });
  });

  it("are not made up when there are none", async () => {
    const { tab, close } = await writingTab();
    close();
    tab.followDraft(() => undefined);

    tab.lock();

    expect(tab.getState()).toEqual({ status: "locked", email });
  });
});

describe("unsaved changes and the session", () => {
  it("are gone after a sign-out, here or in another tab", async () => {
    for (const inOtherTab of [false, true]) {
      const { browser, tab, close } = await writingTab();
      const other = browser.open();
      await (inOtherTab ? other : tab).signOut();
      await vi.waitFor(() => expect(tab.getState()).toEqual({ status: "signed-out" }));
      close();

      await tab.signIn({ email, masterPassword });

      expect(tab.restored).toBeUndefined();
    }
  });

  it("are gone after a sign-out of the locked vault", async () => {
    const { tab, close } = await writingTab();
    tab.lock();
    close();
    await tab.signOut();

    await tab.signIn({ email, masterPassword });

    expect(tab.restored).toBeUndefined();
  });

  it("are not shown to another account that signs in instead", async () => {
    const { browser, tab, close } = await writingTab();
    tab.lock();
    close();
    const bob = await register("bob");
    await browser.open().signIn({ email: bob, masterPassword });
    await vi.waitFor(() => expect(tab.getState()).toEqual({ status: "locked", email: bob }));

    await tab.unlock(masterPassword);
    expect(tab.getState()).toMatchObject({ status: "unlocked", email: bob });
    expect(tab.restored).toBeUndefined();

    await tab.signOut();
    await tab.signIn({ email, masterPassword });
    expect(tab.restored).toBeUndefined();
  });

  it("come back after a sign-in if a save finds that the session has ended", async () => {
    const { browser, tab, close } = await writingTab();
    const deviceId = browser.content.get("credhold.device");
    await newClient(server.url(), { deviceId }).signIn({ email, masterPassword });

    expect(await tab.saveRecord(noteOf("Note"))).toBeUndefined();
    close();

    expect(tab.getState()).toEqual({
      ...{ status: "signed-out", email, notice: "session-ended", hasDraft: true },
    });
    expect(browser.content.has(SESSION_KEY)).toBe(false);
    await tab.signIn({ email, masterPassword });
    expect(takenFrom(tab)).toEqual({ draft });
  });
});

describe("a save", () => {
  const namesIn = (tab: VaultAccess) => {
    const state = tab.getState();
    return state.status === "unlocked" ? state.vault.records.map(({ name }) => name) : undefined;
  };

  it("puts the record into the vault that the page shows", async () => {
    const { tab } = await writingTab();

    const created = await tab.saveRecord(noteOf("First"));
    if (!created || !("done" in created)) throw new Error("Not saved");
    expect(namesIn(tab)).toEqual(["First"]);
    await tab.saveRecord({ ...created.done, name: "Renamed" }, created.done);

    expect(namesIn(tab)).toEqual(["Renamed"]);
  });

  it("that fails says why, and the vault stays as it was", async () => {
    const { tab } = await writingTab();
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

    expect(await tab.saveRecord(noteOf("Note"))).toEqual({ failure: "network" });
    expect(await tab.refresh()).toEqual({ failure: "network" });

    vi.stubGlobal("fetch", send);
    expect(namesIn(tab)).toEqual([]);
    expect(await tab.refresh()).toHaveProperty("done");
  });

  it("does not leave a second copy to restore if the server has taken it at a lock", async () => {
    const { tab, close } = await writingTab();
    const answer = holdNext("/api/ciphers", "answer");
    const saving = tab.saveRecord(noteOf("Note"));
    await answer.reached;

    tab.lock();
    close();
    expect(tab.getState()).toMatchObject({ hasDraft: true });
    answer.release();

    expect(await saving).toBeUndefined();
    expect(tab.getState()).toEqual({ status: "locked", email });
    await tab.unlock(masterPassword);
    expect(tab.restored).toBeUndefined();
    expect(namesIn(tab)).toEqual(["Note"]);
  });
});
