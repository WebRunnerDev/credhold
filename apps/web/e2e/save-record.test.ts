import { type EncryptedRecord, loadCrypto, RecordType, type VaultRecord } from "@credhold/crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { vector } from "../../../packages/crypto/test/vectors";
import { applyDraft, asNew, draftOf, type FormValues, newDraft } from "../src/record-form/draft";
import { MemoryStore, newClient, startServer } from "./server";
import { holdNext } from "./slow-network";

const server = startServer();
const masterPassword = "correct horse battery staple";

afterEach(() => vi.unstubAllGlobals());

/** Calls the server by the protocol, as an official client does. */
async function call(method: string, path: string, sessionToken?: string, body?: object) {
  const response = await fetch(`${server.url()}${path}`, {
    method,
    headers: {
      ...{ Accept: "application/json", "Content-Type": "application/json" },
      ...(sessionToken && { Authorization: `Bearer ${sessionToken}` }),
    },
    body: body && JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  // biome-ignore lint/suspicious/noExplicitAny: the shape is that of the protocol.
  return (text ? JSON.parse(text) : undefined) as any;
}

/**
 * Our client signed in to the account, and what an official one has: the same keys, the same SDK, and
 * the requests of the protocol.
 */
async function twoClients(email: string, password: string) {
  const store = new MemoryStore();
  const client = newClient(server.url(), { store });
  await client.signIn({ email, masterPassword: password });
  const token = store.saved?.sessionToken ?? "";
  const { profile, userDecryption } = await call("GET", "/api/sync", token);
  const account = await (await loadCrypto()).openAccount({
    ...{ userId: profile.id, accountKeys: profile.accountKeys, masterPassword: password },
    masterPasswordUnlock: userDecryption.masterPasswordUnlock,
  });
  const official = {
    token,
    send: (encrypted: object): Promise<EncryptedRecord> =>
      call("POST", "/api/ciphers", token, encrypted),
    save: async (record: VaultRecord, more: object = {}) =>
      official.send({ ...(await account.encryptRecord(record)), ...more }),
    list: async (): Promise<EncryptedRecord[]> => (await call("GET", "/api/ciphers", token)).data,
    raw: (id: unknown) => call("GET", `/api/ciphers/${id}`, token) as Promise<EncryptedRecord>,
    read: async (id: unknown) => account.decryptRecord(await official.raw(id)),
    edit: async (id: unknown, change: Partial<VaultRecord>) => {
      const encrypted = await account.encryptRecord({ ...(await official.read(id)), ...change });
      return call("PUT", `/api/ciphers/${id}`, token, encrypted);
    },
    /** As the apps did before bitwarden/sdk-internal 445d815d5: the wrapped key goes back as it came. */
    editKeepingKey: async (id: unknown, change: Partial<VaultRecord>) => {
      const { key } = await official.raw(id);
      const encrypted = await account.encryptRecord({ ...(await official.read(id)), ...change });
      return call("PUT", `/api/ciphers/${id}`, token, { ...encrypted, key });
    },
    /** With the key of another record in place of its own. */
    readWith: (record: EncryptedRecord, key: unknown) => account.decryptRecord({ ...record, key }),
    archive: (id: unknown) => call("PUT", `/api/ciphers/${id}/archive`, token),
    addFolder: async (name: string) =>
      call("POST", "/api/folders", token, await account.encryptFolder({ name })),
    remove: (id: unknown) => call("DELETE", `/api/ciphers/${id}`, token),
    trash: (id: unknown) => call("PUT", `/api/ciphers/${id}/delete`, token),
    move: (id: unknown, folderId: unknown) =>
      call("PUT", "/api/ciphers/move", token, { ids: [id], folderId }),
    prefer: (id: unknown, preferences: { folderId: unknown; favorite: boolean }) =>
      call("PUT", `/api/ciphers/${id}/partial`, token, preferences),
  };
  return { client, official };
}

async function newAccount() {
  const email = `alice-${crypto.randomUUID()}@example.com`;
  await server.allow(email);
  await newClient(server.url()).register({ email, masterPassword });
  return twoClients(email, masterPassword);
}

/** What the form sends when the user opens the record and changes this. */
const edit = (record: VaultRecord, change: Partial<FormValues>) => {
  const draft = draftOf(record);
  return applyDraft({ ...draft, values: { ...draft.values, ...change } });
};

/** The server takes the next save, and the answer does not arrive. */
function loseNextAnswer() {
  const send = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const response = await send(url, init);
    if (init?.method !== "PUT" && init?.method !== "POST") return response;
    vi.stubGlobal("fetch", send);
    throw new TypeError("Failed to fetch");
  });
}

/** The server lets an edit through that is less than two seconds behind. */
const outlastTolerance = () => new Promise((resolve) => setTimeout(resolve, 2100));

const only = <T>(items: T[]): T => {
  expect(items).toHaveLength(1);
  return items[0] as T;
};

/** A login that uses everything an official client can put in one. */
const login: VaultRecord = {
  ...{ type: RecordType.Login, name: "Work mail", favorite: true, reprompt: 1, notes: "a note" },
  login: {
    ...{ username: "alice", password: "hunter2", passwordRevisionDate: "2025-05-05T05:05:05.000Z" },
    ...{ totp: "otpauth://totp/x?secret=ABC", autofillOnPageLoad: true },
    uris: [
      { uri: "https://mail.example.com", match: 3 },
      { uri: "^https://.*[.]example[.]com/a b$", match: 4 },
    ],
    fido2Credentials: [
      {
        ...{ credentialId: "a5b1c2d3-0000-4000-8000-000000000000", keyType: "public-key" },
        ...{ keyAlgorithm: "ECDSA", keyCurve: "P-256", keyValue: "private-key-of-the-passkey" },
        ...{ rpId: "example.com", rpName: "Example", userName: "alice", userHandle: "aGFuZGxl" },
        ...{ counter: "3", discoverable: "true", creationDate: "2026-12-24T10:00:00.000Z" },
      },
    ],
  },
  fields: [
    { type: 0, name: "City", value: "Almaty" },
    { type: 2, name: "Admin", value: "true" },
    { type: 1, name: "PIN", value: "1111" },
    { type: 3, name: "Same", linkedId: 100 },
  ],
  passwordHistory: [{ password: "hunter1", lastUsedDate: "2025-05-05T05:05:05.000Z" }],
};

describe("an edit in the form", () => {
  it("loses nothing of what an official client has put in a login", async () => {
    const { client, official } = await newAccount();
    const folder = await official.addFolder("Work");
    const newer = { unknownToUs: { since: 2027 } };
    const { id } = await official.save({ ...login, folderId: folder.id }, newer);
    const before = await official.read(id);
    const record = only((await client.sync()).records);

    const saved = await client.saveRecord(edit(record, { username: "bob" }), record);

    const after = await official.read(id);
    expect(after).toEqual({
      ...before,
      login: { ...before.login, username: "bob" },
      // The same key, wrapped anew.
      key: expect.any(String),
      revisionDate: expect.any(String),
    });
    expect(after.revisionDate).not.toBe(before.revisionDate);
    expect(after).toMatchObject({ ...login, login: { ...login.login, username: "bob" } });
    expect(await official.raw(id)).toMatchObject({ ...newer, folderId: folder.id });
    expect(saved).toEqual(after);
    expect(only((await client.sync()).records)).toEqual(after);
  });

  it("leaves the folder and the favorite mark that the record has got meanwhile", async () => {
    const { client, official } = await newAccount();
    const [work, home] = [await official.addFolder("Work"), await official.addFolder("Home")];
    const { id } = await official.save({ ...login, favorite: false });
    const record = only((await client.sync()).records);
    await official.move(id, work.id);
    await official.prefer(id, { folderId: work.id, favorite: true });

    const saved = await client.saveRecord(edit(record, { password: "hunter3" }), record);

    const expected = { folderId: work.id, favorite: true, login: { password: "hunter3" } };
    expect(saved).toMatchObject(expected);
    expect(await official.read(id)).toMatchObject(expected);
    if (!saved) throw new Error("Not saved");
    await official.prefer(id, { folderId: null, favorite: false });
    await client.saveRecord(edit(saved, { folderId: home.id }), saved);
    expect(await official.read(id)).toMatchObject({ folderId: home.id, favorite: false });
  });

  it("saves yes/no and linked fields as an official client reads them", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    const { fields } = draftOf(record).values;
    const changed = fields.map((row) =>
      row.type === 2
        ? { ...row, value: "false" }
        : row.type === 3
          ? { ...row, linkedId: 101 }
          : row,
    );
    const added = { key: 9, type: 2 as const, name: "Remember", value: "true" };

    await client.saveRecord(edit(record, { fields: [...changed, added] }), record);

    const after = await official.read(id);
    expect(after.fields).toEqual([
      { type: 0, name: "City", value: "Almaty" },
      { type: 2, name: "Admin", value: "false" },
      { type: 1, name: "PIN", value: "1111" },
      { type: 3, name: "Same", linkedId: 101 },
      { type: 2, name: "Remember", value: "true" },
    ]);
    expect(after.passwordHistory).toEqual(login.passwordHistory);
  });

  it("puts a replaced password into the history, as an official client does", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);

    await client.saveRecord(edit(record, { password: "hunter3" }), record);

    const after = await official.read(id);
    expect(after.login?.password).toBe("hunter3");
    expect(after.passwordHistory).toEqual([
      { password: "hunter2", lastUsedDate: after.login?.passwordRevisionDate },
      ...(login.passwordHistory ?? []),
    ]);
    expect(Date.now() - Date.parse(after.login?.passwordRevisionDate ?? "")).toBeLessThan(60_000);
  });

  it("opens and keeps the records of a v1 account, with fields that we do not know", async () => {
    const { account, masterPasswordHash, records } = vector("v1-argon2id-password");
    const { salt, kdf } = account.masterPasswordUnlock;
    await server.allow(salt);
    const start = "/identity/accounts/register/send-verification-email";
    await call("POST", "/identity/accounts/register/finish", undefined, {
      ...{
        email: salt,
        emailVerificationToken: await call("POST", start, undefined, { email: salt }),
      },
      masterPasswordUnlock: account.masterPasswordUnlock,
      accountKeys: {
        publicKeyEncryptionKeyPair: {
          ...account.accountKeys.publicKeyEncryptionKeyPair,
          // The server wants it, and nothing here uses it.
          publicKey: "of the vector",
        },
      },
      masterPasswordAuthentication: {
        ...{ kdf, salt, masterPasswordAuthenticationHash: masterPasswordHash },
      },
    });
    const { client, official } = await twoClients(salt, account.masterPassword);
    const logins = records.filter(({ encrypted }) => encrypted.type === RecordType.Login);
    expect(logins.length).toBeGreaterThan(1);
    for (const { encrypted } of logins) {
      const newer = { ...(encrypted.login as object), unknownToUs: "in the login" };
      const { id } = await official.send({ ...encrypted, login: newer, folderId: null });
      const before = await official.read(id);
      const record = (await client.sync()).records.find((one) => one.id === id);
      if (!record) throw new Error("The record is not in the vault");

      await client.saveRecord(edit(record, { note: "edited" }), record);

      expect(await official.read(id)).toEqual({
        ...{ ...before, notes: "edited" },
        ...{ key: expect.any(String), revisionDate: expect.any(String) },
      });
      expect((await official.raw(id)).login).toMatchObject({ unknownToUs: "in the login" });
      const { revisionDate = "" } = await official.read(id);
      expect(client.isOwnChange(String(id), before.revisionDate, revisionDate)).toBe(true);
    }
  });
});

describe("a new record", () => {
  it.each([1, 2] as const)("of type %i opens in an official client", async (type) => {
    const { client, official } = await newAccount();
    const folder = await official.addFolder("Work");
    const draft = newDraft(type);
    const values = { ...draft.values, name: "Door codes", note: "4409", folderId: folder.id };
    if (type === 1) Object.assign(values, { username: "alice", password: "hunter2" });

    const saved = await client.saveRecord(applyDraft({ ...draft, values }));

    expect(await official.read(saved?.id)).toEqual(saved);
    expect(saved).toMatchObject({
      ...{ type, name: "Door codes", notes: "4409", folderId: folder.id, favorite: false },
      ...(type === 1
        ? { login: { username: "alice", password: "hunter2" } }
        : { secureNote: { type: 0 } }),
    });
    expect((await client.sync()).records).toEqual([saved]);
  });
});

describe("two saves", () => {
  it("of one record go one after the other, and the last one stays", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    const read = holdNext(`/api/ciphers/${id}`, "answer");
    const first = client.saveRecord(edit(record, { password: "first" }), record);
    await read.reached;
    const second = client.saveRecord(edit(record, { password: "second" }), record);
    // Long enough for the second one to overtake, if nothing holds it.
    await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 1000))]);
    read.release();
    await Promise.all([first, second]);

    const { login: now, passwordHistory = [] } = await official.read(id);
    expect(now?.password).toBe("second");
    expect(passwordHistory.map(({ password }) => password)).toEqual([
      ...["first", "hunter2", "hunter1"],
    ]);
  });

  it("do not hide a change of another device that the first went over and the second does not know", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const old = only((await client.sync()).records);
    await outlastTolerance();
    await official.edit(id, { notes: "from the phone" });
    const now = only((await client.sync()).records);
    await client.saveRecord(edit(now, { username: "bob" }), now);

    await expect(client.saveRecord(edit(old, { username: "carl" }), old)).rejects.toMatchObject({
      code: "out-of-date",
    });
    expect((await official.read(id)).notes).toBe("from the phone");
  });
});

it("saves into the archive, and the record stays there", async () => {
  const { client, official } = await newAccount();
  const { id } = await official.save(login);
  const record = only((await client.sync()).records);
  await outlastTolerance();
  await official.archive(id);

  const saved = await client.saveRecord(edit(record, { password: "hunter3" }), record);

  expect(saved?.archivedDate).toEqual(expect.any(String));
  expect(await official.read(id)).toEqual(saved);
  expect(saved?.login?.password).toBe("hunter3");
});

describe("a save that is refused", () => {
  it("because the record was changed elsewhere leaves that change alone", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    await outlastTolerance();
    await official.edit(id, { notes: "from the phone" });

    await expect(
      client.saveRecord(edit(record, { note: "from the web" }), record),
    ).rejects.toMatchObject({ code: "out-of-date" });

    expect((await official.read(id)).notes).toBe("from the phone");
  });

  it("because the record is not there any more says so", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    await official.remove(id);

    await expect(client.saveRecord(edit(record, { note: "x" }), record)).rejects.toMatchObject({
      code: "record-gone",
    });
  });

  it("because the record is in the trash says that it is not there any more", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    await outlastTolerance();
    await official.trash(id);

    await expect(client.saveRecord(edit(record, { note: "x" }), record)).rejects.toMatchObject({
      code: "record-gone",
    });
  });

  it("because it is too large, or without a network, says so and saves nothing", async () => {
    const { client } = await newAccount();
    const draft = newDraft(2);
    const large = { ...draft.values, name: "Large", note: "x".repeat(2_000_000) };
    await expect(client.saveRecord(applyDraft({ ...draft, values: large }))).rejects.toMatchObject({
      code: "record-too-large",
    });

    const send = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    const small = applyDraft({ ...draft, values: { ...draft.values, name: "Small" } });
    await expect(client.saveRecord(small)).rejects.toMatchObject({ code: "network" });
    vi.stubGlobal("fetch", send);

    expect((await client.sync()).records).toEqual([]);
  });

  it("is not sent after a lock, and the server's answer to one sent before gives nothing away", async () => {
    const { client } = await newAccount();
    const record = applyDraft({ ...newDraft(2), values: { ...newDraft(2).values, name: "Note" } });
    const answer = holdNext("/api/ciphers", "answer");
    const saving = client.saveRecord(record);
    await answer.reached;

    await client.lock();
    answer.release();

    expect(await saving).toBeUndefined();
    await expect(client.saveRecord(record)).rejects.toMatchObject({ code: "locked" });
    expect((await client.unlock(masterPassword)).records).toHaveLength(1);
  });
});

describe("a save whose answer was lost", () => {
  it("is no change of another device, also when more was typed since", async () => {
    const { client, official } = await newAccount();
    const { id } = await official.save(login);
    const record = only((await client.sync()).records);
    await outlastTolerance();
    for (const password of ["hunter3", "hunter4"]) {
      loseNextAnswer();
      await expect(client.saveRecord(edit(record, { password }), record)).rejects.toMatchObject({
        code: "network",
      });
      expect((await official.read(id)).login?.password).toBe(password);
      await outlastTolerance();
    }

    await client.saveRecord(edit(record, { password: "hunter5" }), record);

    const after = await official.read(id);
    expect(after.login?.password).toBe("hunter5");
    expect(after.passwordHistory?.map(({ password }) => password)).toEqual([
      ...["hunter4", "hunter3", "hunter2", "hunter1"],
    ]);
    await outlastTolerance();
    await official.edit(id, { notes: "from the phone" });
    await expect(
      client.saveRecord(edit(record, { password: "hunter6" }), record),
    ).rejects.toMatchObject({ code: "out-of-date" });
  });

  it.each(["edit", "editKeepingKey"] as const)(
    "does not go over what another device has changed since: %s",
    async (editElsewhere) => {
      const { client, official } = await newAccount();
      const { id } = await official.save(login);
      const record = only((await client.sync()).records);
      await outlastTolerance();
      const save = () => client.saveRecord(edit(record, { password: "hunter3" }), record);
      loseNextAnswer();
      await expect(save()).rejects.toMatchObject({ code: "network" });
      await outlastTolerance();
      await official[editElsewhere](id, { notes: "from the phone" });
      const theirs = await official.read(id);

      await expect(save()).rejects.toMatchObject({ code: "out-of-date" });
      await client.lock();
      const now = only((await client.unlock(masterPassword)).records);
      const { revisionDate: from = "" } = record;

      expect(client.isOwnChange(String(id), from, now.revisionDate ?? "")).toBe(false);
      await expect(save()).rejects.toMatchObject({ code: "out-of-date" });
      expect(await official.read(id)).toEqual(theirs);
    },
  );

  it.each(["edit", "editKeepingKey"] as const)(
    "of a new record that another device has changed since is a conflict, and no second record: %s",
    async (editElsewhere) => {
      const { client, official } = await newAccount();
      const before = await official.save(login);
      const draft = newDraft(2);
      const save = () => {
        const record = applyDraft({ ...draft, values: { ...draft.values, name: "Note" } });
        return client.saveRecord(record, undefined, { form: draft.form, isIn: () => false });
      };
      loseNextAnswer();
      await expect(save()).rejects.toMatchObject({ code: "network" });
      await outlastTolerance();
      // Our client has not seen the record yet.
      const created = (await official.list()).find(({ id }) => id !== before.id);
      await official[editElsewhere](created?.id, { notes: "from the phone" });
      await client.lock();
      await client.unlock(masterPassword);

      await expect(save()).rejects.toMatchObject({ code: "out-of-date" });
      await expect(save()).rejects.toMatchObject({ code: "out-of-date" });

      expect(client.createdFrom(draft.form)).toBe(created?.id);
      expect((await client.sync()).records).toHaveLength(2);
      expect((await official.read(created?.id)).notes).toBe("from the phone");
    },
  );

  it("makes no second record when the user saves again", async () => {
    const { client } = await newAccount();
    const draft = newDraft(2);
    const save = (name: string) => {
      const record = applyDraft({ ...draft, values: { ...draft.values, name } });
      return client.saveRecord(record, undefined, { form: "1" });
    };
    loseNextAnswer();
    await expect(save("Note")).rejects.toMatchObject({ code: "network" });

    const saved = await save("Renamed note");

    expect(saved?.name).toBe("Renamed note");
    expect(only((await client.sync()).records)).toEqual(saved);
  });
});

describe("a new record in place of one that is gone", () => {
  it("has all that a copy has in an official client, and the old one stays in the trash", async () => {
    const { client, official } = await newAccount();
    const folder = await official.addFolder("Work");
    const encrypted = await official.save({ ...login, folderId: folder.id });
    const unknown = { newField: { from: "a newer client" } };
    await call("PUT", `/api/ciphers/${encrypted.id}`, official.token, {
      ...{ ...encrypted, ...unknown, lastKnownRevisionDate: encrypted.revisionDate },
    });
    const record = only((await client.sync()).records);
    await official.trash(encrypted.id);
    await call("DELETE", `/api/folders/${folder.id}`, official.token);
    const trashed = await official.raw(encrypted.id);
    const draft = draftOf(record);
    const edited = { ...draft, values: { ...draft.values, password: "hunter3" } };
    await expect(client.saveRecord(applyDraft(edited), record)).rejects.toMatchObject({
      code: "record-gone",
    });

    const copy = asNew(edited);
    const save = () => client.saveRecord(applyDraft(copy), undefined, { form: copy.form });
    loseNextAnswer();
    await expect(save()).rejects.toMatchObject({ code: "network" });
    const saved = await save();

    expect(await official.raw(encrypted.id)).toEqual(trashed);
    expect((await client.sync()).records).toHaveLength(2);
    expect(saved?.id).not.toBe(encrypted.id);
    const { fido2Credentials, ...section } = login.login ?? {};
    const read = await official.read(saved?.id);
    expect(read).toMatchObject({
      ...{ type: 1, name: "Work mail", favorite: true, reprompt: 1, notes: "a note" },
      ...{ login: { ...section, password: "hunter3" }, fields: login.fields },
    });
    expect(read.login?.fido2Credentials).toBeUndefined();
    expect(read.passwordHistory).toBeUndefined();
    expect(read.folderId ?? undefined).toBeUndefined();
    expect(read.deletedDate).toBeUndefined();
    expect((await official.raw(saved?.id)).newField).toEqual({ from: "a newer client" });
    // Every save wraps the key anew, so only this tells that it is another key.
    const copied = await official.raw(saved?.id);
    expect((await official.readWith(copied, copied.key)).name).toBe("Work mail");
    await expect(official.readWith(copied, encrypted.key)).rejects.toThrow();
  });
});

it("counts as saved if the server has what the form would save", async () => {
  const { client, official } = await newAccount();
  const { id } = await official.save(login);
  const record = only((await client.sync()).records);
  await outlastTolerance();
  await official.edit(id, { notes: "the same" });
  const before = await official.read(id);
  const isIn = ({ notes }: VaultRecord) => notes === "the same";

  const edited = edit(record, { note: "the same" });

  expect(await client.saveRecord(edited, record, { isIn })).toEqual(before);
  expect(await official.read(id)).toEqual(before);
});
