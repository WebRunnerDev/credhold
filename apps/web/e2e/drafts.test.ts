import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDraft, asNew, draftOf, newDraft } from "../src/record-form/draft";
import { afterUnlock } from "../src/record-form/open-form";
import { SESSION_KEY } from "../src/session/browser-store";
import type { VaultAccess } from "../src/session/vault-access";
import { Browser } from "./browser";
import { MemoryStore, newClient, startServer } from "./server";
import { holdNext } from "./slow-network";

const server = startServer();
const masterPassword = "correct horse battery staple";
const MINUTE = 60_000;
const draft = { form: "mail", password: "typed-and-not-saved" };
/** What the user goes on to type in another form. */
const nextDraft = { form: "next", password: "typed-later" };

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

/** Ends the session of the browser on the server, which the next request finds out. */
const endSession = (browser: Browser) =>
  newClient(server.url(), { deviceId: browser.content.get("credhold.device") }).signIn({
    email,
    masterPassword,
  });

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

  it("are not promised after a sign-out in another tab that is noticed in two steps", async () => {
    const { browser, tab } = await writingTab();
    const other = browser.open();
    // The storage has told of it, and the message is still on the way.
    browser.content.delete(SESSION_KEY);
    await tab.followStore();
    expect(tab.getState()).toEqual({ status: "signed-out", hasDraft: true });

    await other.signOut();

    expect(tab.getState()).toEqual({ status: "signed-out" });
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
    await endSession(browser);

    expect(await tab.saveRecord(noteOf("Note"))).toBeUndefined();
    close();

    expect(tab.getState()).toEqual({
      ...{ status: "signed-out", email, notice: "session-ended", hasDraft: true },
    });
    expect(browser.content.has(SESSION_KEY)).toBe(false);
    await tab.signIn({ email, masterPassword });
    expect(takenFrom(tab)).toEqual({ draft });
  });

  it("are those of the form that is open when the session ends, not of one closed before", async () => {
    const { browser, tab, close } = await writingTab();
    await endSession(browser);
    const request = holdNext("/api/ciphers", "request");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await request.reached;
    close();
    tab.followDraft(() => nextDraft);
    request.release();
    expect(await saving).toBeUndefined();

    expect(tab.getState()).toMatchObject({ status: "signed-out", hasDraft: true });
    await tab.signIn({ email, masterPassword });
    expect(takenFrom(tab)).toEqual({ draft: nextDraft });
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
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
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

  it("leaves the unsaved changes of another form alone when its answer comes after a lock", async () => {
    const { tab, close } = await writingTab();
    const answer = holdNext("/api/ciphers", "answer");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await answer.reached;
    close();
    tab.followDraft(() => nextDraft);

    tab.lock();
    answer.release();
    await saving;

    expect(tab.getState()).toEqual({ status: "locked", email, hasDraft: true });
    await tab.unlock(masterPassword);
    expect(takenFrom(tab)).toEqual({ draft: nextDraft });
  });

  it("that the server has taken is known after an unlock, before its answer and after", async () => {
    const { tab } = await writingTab();
    const answer = holdNext("/api/ciphers", "answer");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await answer.reached;
    tab.lock();
    await tab.unlock(masterPassword);
    const state = tab.getState();
    const id = state.status === "unlocked" && state.vault.records[0]?.id;

    expect(id).toEqual(expect.any(String));
    expect(tab.createdFrom(draft.form)).toBe(id);
    answer.release();
    expect(await saving).toBeUndefined();

    await tab.saveRecord(noteOf("Renamed"), undefined, { form: draft.form });
    expect(namesIn(tab)).toEqual(["Renamed"]);
    expect(tab.createdFrom(nextDraft.form)).toBeUndefined();
  });

  it("that finds the record gone takes it out of the list, and a new one can take its place", async () => {
    const { tab } = await writingTab();
    const created = await tab.saveRecord(noteOf("Old"));
    if (!created || !("done" in created)) throw new Error("Not saved");
    const store = new MemoryStore();
    await newClient(server.url(), { store }).signIn({ email, masterPassword });
    const trashed = await fetch(`${server.url()}/api/ciphers/${created.done.id}/delete`, {
      method: "PUT",
      headers: { authorization: `Bearer ${store.saved?.sessionToken}` },
    });
    expect(trashed.ok).toBe(true);
    const edited = draftOf(created.done);

    const failed = await tab.saveRecord(applyDraft(edited), edited.original, { form: edited.form });
    expect(failed).toEqual({ failure: "record-gone" });
    expect(namesIn(tab)).toEqual([]);

    const copy = asNew(edited);
    const answer = holdNext("/api/ciphers", "answer");
    const saving = tab.saveRecord(applyDraft(copy), undefined, { form: copy.form });
    await answer.reached;
    tab.lock();
    await tab.unlock(masterPassword);
    answer.release();
    await saving;

    const state = tab.getState();
    const records = state.status === "unlocked" ? state.vault.records : [];
    const now = records.filter(({ deletedDate }) => !deletedDate);
    expect(now.map(({ name }) => name)).toEqual(["Old"]);
    expect(afterUnlock({ draft: copy }, now, tab)).toEqual({ selectedId: now[0]?.id });
    expect(now[0]?.id).not.toBe(created.done.id);
  });

  it("that the server takes only after the unlock appears in the vault", async () => {
    const { tab } = await writingTab();
    const request = holdNext("/api/ciphers", "request");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await request.reached;
    tab.lock();
    await tab.unlock(masterPassword);
    expect(namesIn(tab)).toEqual([]);

    request.release();
    await saving;

    await vi.waitFor(() => expect(namesIn(tab)).toEqual(["Note"]));
  });

  it("that the server takes while the vault is being opened, but after its sync, appears too", async () => {
    const { tab } = await writingTab();
    const request = holdNext("/api/ciphers", "request");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await request.reached;
    tab.lock();
    const sync = holdNext("/api/sync", "answer");
    const unlocking = tab.unlock(masterPassword);
    await sync.reached;

    request.release();
    await saving;
    sync.release();
    await unlocking;

    await vi.waitFor(() => expect(namesIn(tab)).toEqual(["Note"]));
  });

  it("does not drop what was typed on in the same form after an unlock", async () => {
    const { tab, close } = await writingTab();
    const answer = holdNext("/api/ciphers", "answer");
    const saving = tab.saveRecord(noteOf("Note"), undefined, { form: draft.form });
    await answer.reached;
    tab.lock();
    close();
    await tab.unlock(masterPassword);
    takenFrom(tab);
    const typedOn = { ...draft, password: "typed-on" };
    tab.followDraft(() => typedOn);
    tab.lock();

    answer.release();
    await saving;

    expect(tab.getState()).toMatchObject({ status: "locked", hasDraft: true });
    await tab.unlock(masterPassword);
    expect(takenFrom(tab)).toEqual({ draft: typedOn });
  });

  it("of an edit names the record until it ends, also after a lock and an unlock", async () => {
    const { tab } = await writingTab();
    const created = await tab.saveRecord(noteOf("Note"));
    if (!created || !("done" in created)) throw new Error("Not saved");
    const { id = "" } = created.done;
    const answer = holdNext(`/api/ciphers/${id}`, "answer");
    const saving = tab.saveRecord({ ...created.done, name: "Renamed" }, created.done);
    await answer.reached;

    expect(tab.getState()).toMatchObject({ savingIds: [id] });
    tab.lock();
    await tab.unlock(masterPassword);
    expect(tab.getState()).toMatchObject({ status: "unlocked", savingIds: [id] });
    answer.release();
    await saving;
    expect(tab.getState()).toMatchObject({ status: "unlocked", savingIds: [] });
  });

  it("is told from a change of another device also after a lock", async () => {
    const { tab } = await writingTab();
    const created = await tab.saveRecord(noteOf("First"));
    if (!created || !("done" in created)) throw new Error("Not saved");
    const { id = "", revisionDate = "" } = created.done;
    const renamed = await tab.saveRecord({ ...created.done, name: "Renamed" }, created.done);
    if (!renamed || !("done" in renamed)) throw new Error("Not saved");
    tab.lock();
    await tab.unlock(masterPassword);

    expect(tab.isOwnChange(id, revisionDate, renamed.done.revisionDate ?? "")).toBe(true);
    expect(tab.isOwnChange(id, "2026-01-01T00:00:00.000Z", revisionDate)).toBe(false);
  });
});
