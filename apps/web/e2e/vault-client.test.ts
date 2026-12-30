import { type EncryptedFolder, loadCrypto, RecordType, type VaultRecord } from "@credhold/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedSession } from "../src/vault-client/session";
import { MemoryStore, newClient, startServer } from "./server";
import { holdNext, startSecond } from "./slow-network";

const server = startServer();
const masterPassword = "correct horse battery staple";

let email: string;
beforeEach(async () => {
  email = `alice-${crypto.randomUUID()}@example.com`;
  await server.allow(email);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A client whose user has registered and signed in, with where it keeps its session. */
async function signedInClient() {
  const store = new MemoryStore();
  const deviceId = crypto.randomUUID();
  const client = newClient(server.url(), { store, deviceId });
  await client.register({ email, masterPassword });
  await client.signIn({ email, masterPassword });
  return { client, store, deviceId };
}

/** Replaces the saved session token with one that is to the server the same as an expired one. */
function expireSessionToken(store: MemoryStore): SavedSession {
  if (!store.saved) throw new Error("Nobody is signed in");
  const { sessionToken } = store.saved;
  store.saved = { ...store.saved, sessionToken: `${sessionToken.slice(0, -8)}AAAAAAAA` };
  return store.saved;
}

const askServer = async (path: string, body?: object, sessionToken?: string) => {
  const response = await fetch(`${server.url()}${path}`, {
    method: body ? "POST" : "GET",
    headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
    body: body && JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  // biome-ignore lint/suspicious/noExplicitAny: the assertions check what is in it.
  return response.json() as Promise<any>;
};

it("registers a v2 account and opens its empty vault on two devices", async () => {
  const typed = ` ${email.toUpperCase()} `;
  const first = newClient(server.url());

  await first.register({ email: typed, masterPassword, name: "Alice" });
  expect(first.state).toBe("signed-out");
  const vault = await first.signIn({ email: typed, masterPassword });

  expect(vault).toEqual({
    ...{ email, name: "Alice", records: [], folders: [] },
    ...{ unreadableRecordIds: [], unreadableFolderIds: [] },
  });
  expect(first.state).toBe("unlocked");
  expect(await newClient(server.url()).signIn({ email, masterPassword })).toEqual(vault);
});

it("gives a new account Argon2id and the keys of v2 from the start", async () => {
  const { store } = await signedInClient();

  expect(await askServer("/identity/accounts/prelogin/password", { email })).toMatchObject({
    kdfSettings: { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 },
  });
  expect(await askServer("/api/sync", undefined, store.saved?.sessionToken)).toMatchObject({
    profile: { accountKeys: { securityState: { securityVersion: 2 } } },
  });
});

describe("a refusal", () => {
  it("is one for a wrong password and an unknown email, as the server tells them", async () => {
    const { store } = await signedInClient();
    const saved = store.saved;
    const client = newClient(server.url(), { store });

    for (const wrong of [
      { email, masterPassword: "not the password" },
      { email: "nobody@example.com", masterPassword },
    ]) {
      await expect(client.signIn(wrong)).rejects.toMatchObject({ code: "wrong-email-or-password" });
    }
    expect(client.state).toBe("signed-out");
    expect(store.saved).toEqual(saved);
  });

  it("tells an email outside the email allowlist from one that is registered", async () => {
    const client = newClient(server.url());
    await client.register({ email, masterPassword });

    await expect(
      client.register({ email: "stranger@example.com", masterPassword }),
    ).rejects.toMatchObject({ code: "email-not-allowed" });
    await expect(client.register({ email, masterPassword })).rejects.toMatchObject({
      code: "email-taken",
    });
  });

  it("of any other kind keeps the server's reason", async () => {
    await expect(
      newClient(server.url()).register({ email: "not an email", masterPassword }),
    ).rejects.toMatchObject({ code: "server", status: 400, reason: "email: Not an email address" });
  });

  it("is not mistaken for a wrong password when there is no such server", async () => {
    const credentials = { email, masterPassword };
    const notOurs = newClient(`${server.url()}/nowhere`);
    await expect(notOurs.signIn(credentials)).rejects.toMatchObject({ code: "server" });
    // The discard port, where nothing listens.
    const noServer = newClient("http://127.0.0.1:9");
    await expect(noServer.signIn(credentials)).rejects.toMatchObject({ code: "network" });
  });
});

describe("the keys", () => {
  it("are gone after a lock, and only the master password brings them back", async () => {
    const { client } = await signedInClient();

    await client.lock();

    expect(client.state).toBe("locked");
    await expect(client.sync()).rejects.toMatchObject({ code: "locked" });
    await expect(client.unlock("not the password")).rejects.toMatchObject({
      code: "wrong-master-password",
    });
    expect(client.state).toBe("locked");
    expect(await client.unlock(masterPassword)).toMatchObject({ email, records: [] });
    expect(client.state).toBe("unlocked");
  });

  it("are not saved: the next visit takes up the session, and the vault is locked", async () => {
    const { store } = await signedInClient();
    expect(store.saved).toEqual({
      email,
      sessionToken: expect.any(String),
      refreshToken: expect.any(String),
    });

    const nextVisit = newClient(server.url(), { store });
    expect(await nextVisit.restore()).toBe(true);

    expect(nextVisit.state).toBe("locked");
    await expect(nextVisit.sync()).rejects.toMatchObject({ code: "locked" });
    expect(await nextVisit.unlock(masterPassword)).toMatchObject({ email });
  });

  it("do not come back when the lock falls into an unlock, a sync or a sign-in", async () => {
    const { client } = await signedInClient();
    for (const work of [
      () => client.sync(),
      () => client.unlock(masterPassword),
      () => client.signIn({ email, masterPassword }),
    ]) {
      const working = expect(work()).rejects.toMatchObject({ code: "locked" });
      await client.lock();
      await working;
      expect(client.state).toBe("locked");
      expect(await client.unlock(masterPassword)).toMatchObject({ email });
    }
  });
});

describe("a confirmation of the master password", () => {
  it("tells the right one from a wrong one without the server, and leaves the vault open", async () => {
    const { client } = await signedInClient();
    const send = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

    await expect(client.confirm("not the password")).rejects.toMatchObject({
      code: "wrong-master-password",
    });
    await client.confirm(masterPassword);

    vi.stubGlobal("fetch", send);
    expect(client.state).toBe("unlocked");
    expect(await client.sync()).toMatchObject({ email });
  });

  it("does not count once the vault is locked, even if the lock falls into it", async () => {
    const { client } = await signedInClient();

    const confirming = expect(client.confirm(masterPassword)).rejects.toMatchObject({
      code: "locked",
    });
    await client.lock();

    await confirming;
    await expect(client.confirm(masterPassword)).rejects.toMatchObject({ code: "locked" });
    expect(client.state).toBe("locked");
  });
});

describe("the session", () => {
  it("is not there on a first visit", async () => {
    const client = newClient(server.url());

    expect(await client.restore()).toBe(false);
    await expect(client.unlock(masterPassword)).rejects.toMatchObject({ code: "signed-out" });
    await expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });
  });

  it("goes on with a new session token when the server refuses the old one", async () => {
    const { store } = await signedInClient();
    const { sessionToken: refused, refreshToken } = expireSessionToken(store);
    const nextVisit = newClient(server.url(), { store });
    await nextVisit.restore();

    expect(await nextVisit.unlock(masterPassword)).toMatchObject({ email });

    expect(store.saved?.refreshToken).toBe(refreshToken);
    expect(store.saved?.sessionToken).not.toBe(refused);
    await askServer("/api/sync", undefined, store.saved?.sessionToken);
  });

  it("ends, with the keys, when the same device signs in anew", async () => {
    const { client, store, deviceId } = await signedInClient();
    await newClient(server.url(), { deviceId }).signIn({ email, masterPassword });

    await expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });

    expect(client.state).toBe("signed-out");
    expect(store.saved).toBeNull();
  });

  it("that has ended does not take away the one another tab has begun", async () => {
    const { client, store, deviceId } = await signedInClient();
    const otherTab = newClient(server.url(), { store, deviceId });
    await otherTab.signIn({ email, masterPassword });
    const saved = store.saved;

    await expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });

    expect(store.saved).toEqual(saved);
    expect(await otherTab.sync()).toMatchObject({ email });
  });

  it("outlives a time without a network", async () => {
    const { store } = await signedInClient();
    const saved = store.saved;
    const offline = newClient("http://127.0.0.1:9", { store });
    await offline.restore();

    await expect(offline.unlock(masterPassword)).rejects.toMatchObject({ code: "network" });

    expect(offline.state).toBe("locked");
    expect(store.saved).toEqual(saved);
  });
});

describe("signing out", () => {
  const isRefused = async (saved: SavedSession | null) => {
    const headers = { Authorization: `Bearer ${saved?.sessionToken}` };
    return (await fetch(`${server.url()}/api/sync`, { headers })).status === 401;
  };

  it("wipes the keys and the saved session, and ends it on the server", async () => {
    const { client, store } = await signedInClient();
    const { saved } = store;

    const signingOut = client.signOut();
    expect(client.state).toBe("signed-out");
    await signingOut;

    expect(store.saved).toBeNull();
    expect(await isRefused(saved)).toBe(true);
    await expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });
    expect(await client.signIn({ email, masterPassword })).toMatchObject({ email });
  });

  it("ends a session whose session token has expired", async () => {
    const { store, deviceId } = await signedInClient();
    const { refreshToken } = expireSessionToken(store);
    const nextVisit = newClient(server.url(), { store, deviceId });
    await nextVisit.restore();

    await nextVisit.signOut();

    const response = await fetch(`${server.url()}/identity/connect/token`, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
    });
    expect(response.status).toBe(400);
    expect(store.saved).toBeNull();
  });

  it("without a network still forgets the session here, and says that the server was not told", async () => {
    const { store } = await signedInClient();
    const offline = newClient("http://127.0.0.1:9", { store });
    await offline.restore();

    await expect(offline.signOut()).rejects.toMatchObject({ code: "network" });

    expect(offline.state).toBe("signed-out");
    expect(store.saved).toBeNull();
  });

  it("keeps an unlock that is under way from opening the vault", async () => {
    const { client } = await signedInClient();
    const answer = holdNext("/api/sync", "answer");
    const unlocking = expect(client.unlock(masterPassword)).rejects.toMatchObject({
      code: "signed-out",
    });
    await answer.reached;

    await client.signOut();
    answer.release();
    await unlocking;

    expect(client.state).toBe("signed-out");
  });

  it("leaves the session that another tab has begun meanwhile", async () => {
    const { client, store, deviceId } = await signedInClient();
    const otherTab = newClient(server.url(), { store, deviceId });
    await otherTab.signIn({ email, masterPassword });
    const { saved } = store;

    await client.signOut();

    expect(store.saved).toEqual(saved);
    expect(await otherTab.sync()).toMatchObject({ email });
  });
});

describe("the store that several tabs share", () => {
  it("tells whether it still has the session of this client", async () => {
    const { client, store, deviceId } = await signedInClient();
    expect(await client.isCurrent()).toBe(true);

    await newClient(server.url(), { store, deviceId }).signIn({ email, masterPassword });
    expect(await client.isCurrent()).toBe(false);

    expect(await client.restore()).toBe(true);
    expect(await client.isCurrent()).toBe(true);
    expect(client.state).toBe("locked");
  });

  it("takes the session and the keys away once another tab has signed out", async () => {
    const { client, store } = await signedInClient();
    store.saved = null;
    expect(await client.isCurrent()).toBe(false);

    expect(await client.restore()).toBe(false);

    expect(client.state).toBe("signed-out");
    expect(await client.isCurrent()).toBe(true);
  });
});

it("says that an account wants a second factor, which is not a wrong password", async () => {
  await signedInClient();
  await server.turnTotpOn(email);
  const client = newClient(server.url());

  await expect(client.signIn({ email, masterPassword })).rejects.toMatchObject({
    code: "second-factor-required",
  });
  await expect(client.signIn({ email, masterPassword: "not it" })).rejects.toMatchObject({
    code: "wrong-email-or-password",
  });
  expect(client.state).toBe("signed-out");
});

describe("calls that overlap", () => {
  const TOKENS = "/identity/connect/token";

  it("do not mix the session of one user with the keys of another", async () => {
    const { client } = await signedInClient();
    const bob = { email: `bob-${email}`, masterPassword: "the password of Bob" };
    await server.allow(bob.email);
    await newClient(server.url()).register(bob);

    const tokens = holdNext(TOKENS, "answer");
    const signingIn = expect(client.signIn(bob)).rejects.toMatchObject({ code: "locked" });
    await tokens.reached;
    const { result: unlocking } = await startSecond(
      () => client.unlock(masterPassword),
      server.url(),
    );
    const unlocked = expect(unlocking).rejects.toMatchObject({ code: "wrong-master-password" });
    tokens.release();
    await Promise.all([signingIn, unlocked]);

    expect(client.state).toBe("locked");
    expect(await client.unlock(bob.masterPassword)).toMatchObject({ email: bob.email });
  });

  it("leave the session of the last sign-in when the same one is sent twice", async () => {
    const { client } = await signedInClient();
    const credentials = { email, masterPassword };

    const tokens = holdNext(TOKENS, "answer");
    const first = client.signIn(credentials).catch((error) => error);
    await tokens.reached;
    const { result: second } = await startSecond(() => client.signIn(credentials), server.url());
    tokens.release();

    expect(await first).toMatchObject({ code: "locked" });
    expect(await second).toMatchObject({ email });
    expect(client.state).toBe("unlocked");
    expect(await client.sync()).toMatchObject({ email });
  });

  it("let a sign-in go on when a sync finds that the session before it has ended", async () => {
    const { client, deviceId } = await signedInClient();
    await newClient(server.url(), { deviceId }).signIn({ email, masterPassword });

    const refusal = holdNext(TOKENS, "answer");
    const syncing = expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });
    await refusal.reached;
    const tokens = holdNext(TOKENS, "answer");
    const signingIn = client.signIn({ email, masterPassword }).catch((error) => error);
    await tokens.reached;
    refusal.release();
    await syncing;
    tokens.release();

    expect(await signingIn).toMatchObject({ email, records: [] });
    expect(client.state).toBe("unlocked");
  });

  it("do not bring the keys back when a sync ends the session during an unlock", async () => {
    const { client, deviceId } = await signedInClient();

    const request = holdNext("/api/sync", "request");
    const syncing = expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });
    await request.reached;
    const answer = holdNext("/api/sync", "answer");
    const unlocking = expect(client.unlock(masterPassword)).rejects.toMatchObject({
      code: "signed-out",
    });
    await answer.reached;
    await newClient(server.url(), { deviceId }).signIn({ email, masterPassword });
    request.release();
    await syncing;
    answer.release();
    await unlocking;

    expect(client.state).toBe("signed-out");
    await expect(client.sync()).rejects.toMatchObject({ code: "signed-out" });
  });

  it("do not put the saved session in place of the one a sign-in has begun", async () => {
    const { store, deviceId } = await signedInClient();
    const loading = Promise.withResolvers<void>();
    const slowStore = new MemoryStore();
    slowStore.load = async () => {
      const { saved } = store;
      await loading.promise;
      return saved;
    };
    const client = newClient(server.url(), { store: slowStore, deviceId });

    const restoring = client.restore();
    const { result: signingIn } = await startSecond(
      () => client.signIn({ email, masterPassword }),
      server.url(),
    );
    loading.resolve();

    expect(await restoring).toBe(true);
    expect(await signingIn).toMatchObject({ email });
    expect(client.state).toBe("unlocked");
    expect(await client.sync()).toMatchObject({ email });
  });
});

it("decrypts what another client has saved, and names what it cannot read", async () => {
  const { client, store } = await signedInClient();
  const { sessionToken } = store.saved ?? {};
  const { profile, userDecryption } = await askServer("/api/sync", undefined, sessionToken);
  const { masterPasswordUnlock } = userDecryption;
  const { accountKeys, id: userId } = profile;
  const account = { userId, masterPassword, masterPasswordUnlock, accountKeys };
  const otherClient = await (await loadCrypto()).openAccount(account);
  const login: VaultRecord = {
    ...{ type: RecordType.Login, name: "Mail", favorite: true, reprompt: 0 },
    login: { username: "alice", password: "hunter2" },
  };
  const save = (path: string, body: object) => askServer(path, body, sessionToken);
  const folder = await otherClient.encryptFolder({ name: "Work" });
  await save("/api/folders", folder);
  await save("/api/ciphers", await otherClient.encryptRecord(login));
  const damage = (text: string) => `${text.slice(0, -8)}AAAAAAA=`;
  const damagedFolder = await save("/api/folders", {
    name: damage(folder.name),
  } satisfies EncryptedFolder);
  const encrypted = await otherClient.encryptRecord(login);
  const damagedRecord = await save("/api/ciphers", {
    ...encrypted,
    key: damage(String(encrypted.key)),
  });

  const vault = await client.sync();

  expect(vault.records).toMatchObject([login]);
  expect(vault.folders).toMatchObject([{ name: "Work" }]);
  expect(vault.unreadableRecordIds).toEqual([damagedRecord.id]);
  expect(vault.unreadableFolderIds).toEqual([damagedFolder.id]);
});
