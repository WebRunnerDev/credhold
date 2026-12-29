import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runNightlyJobs } from "../src/system/nightly";
import { CLIENT_HASH, messageOf, register, v2Registration } from "./accounts";
import { callApi, signIn } from "./sign-in";

// The paths, methods and bodies are those of the official clients: ciphers_api.rs of
// bitwarden/sdk-internal for the trash, default-cipher-archive.service.ts and api.service.ts of
// bitwarden/clients for the archive and the purge. The ciphertext is made up.

const START = Date.parse("2027-01-10T12:00:00Z");
const SECOND = 1000;
const LATER = "2027-01-10T12:00:05.000Z";
const MISSING = "bc020600-0000-4000-8000-000000000000";

type Item = Record<string, unknown> & { id: string; revisionDate: string };

let token: string;

const send = (method: string, path: string, body?: object) => callApi(path, token, body, method);

const succeed = async <T = Item>(response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  return answer.json<T>();
};

/** For a request that is answered with an empty body. */
const done = async (response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  expect(await answer.text()).toBe("");
};

const refused = async (response: Promise<Response>, status: number, message: string) => {
  const answer = await response;
  expect(answer.status).toBe(status);
  expect(await messageOf(answer)).toBe(message);
};

const record = { type: 1, name: "encrypted-name", login: { username: "encrypted-username" } };

const create = (change: object = {}) =>
  succeed(send("POST", "/api/ciphers", { ...record, ...change }));
const createFolder = () => succeed(send("POST", "/api/folders", { name: "encrypted-folder" }));
const read = (id: string) => succeed(send("GET", `/api/ciphers/${id}`));
const synced = () =>
  succeed<{ ciphers: Item[]; folders: Item[] }>(send("GET", "/api/sync?excludeDomains=true"));
const revisionDate = () => succeed<number>(send("GET", "/api/accounts/revision-date"));

const at = (seconds: number) => vi.setSystemTime(START + seconds * SECOND);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await env.DB.exec("DELETE FROM attempts");
  await register();
  token = (await signIn()).access_token;
});

afterEach(() => {
  vi.useRealTimers();
});

const trash = (id: string) => done(send("PUT", `/api/ciphers/${id}/delete`));
const restore = (id: string) => succeed(send("PUT", `/api/ciphers/${id}/restore`));
const archive = (id: string) => succeed(send("PUT", `/api/ciphers/${id}/archive`));
const unarchive = (id: string) => succeed(send("PUT", `/api/ciphers/${id}/unarchive`));

describe("a record", () => {
  it("goes to the trash, stays in the sync with the date, and comes back as it was", async () => {
    const { id: folderId } = await createFolder();
    const other = await create();
    const created = await create({ folderId, favorite: true });

    at(5);
    await trash(created.id);

    // The revision date moves too, as in Vaultwarden and in the official server.
    const trashed = { ...created, deletedDate: LATER, revisionDate: LATER };
    expect(await read(created.id)).toEqual(trashed);
    expect((await synced()).ciphers).toEqual(expect.arrayContaining([other, trashed]));
    expect(await revisionDate()).toBe(START + 5 * SECOND);

    at(10);
    const restored = await restore(created.id);

    expect(restored).toEqual({ ...created, revisionDate: "2027-01-10T12:00:10.000Z" });
    expect(await read(created.id)).toEqual(restored);
    expect(await read(other.id)).toEqual(other);
    expect(await revisionDate()).toBe(START + 10 * SECOND);
  });

  it("is deleted for good, from the trash or not, and leaves nothing behind", async () => {
    const { id: folderId } = await createFolder();
    const kept = await create();
    const [active, trashed] = [await create({ folderId, favorite: true }), await create()];
    await trash(trashed.id);
    at(5);

    await done(send("DELETE", `/api/ciphers/${active.id}`));
    await done(send("DELETE", `/api/ciphers/${trashed.id}`));

    expect((await synced()).ciphers).toEqual([kept]);
    await refused(send("GET", `/api/ciphers/${active.id}`), 404, "Resource not found.");
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it("in the trash is edited and moved there, and stays in it", async () => {
    const { id: folderId } = await createFolder();
    const { id } = await create();
    at(5);
    await trash(id);
    at(10);

    const edited = await succeed(send("PUT", `/api/ciphers/${id}`, { ...record, name: "new" }));
    expect(edited).toMatchObject({ name: "new", deletedDate: LATER });
    await succeed(send("PUT", `/api/ciphers/${id}/partial`, { folderId: null, favorite: true }));
    await done(send("PUT", "/api/ciphers/move", { ids: [id], folderId }));

    expect(await read(id)).toEqual({ ...edited, folderId, favorite: true });
  });

  it("goes to the archive and back, with no change to the record itself", async () => {
    const { id: folderId } = await createFolder();
    const other = await create();
    const created = await create({ folderId, favorite: true });

    at(5);
    const archived = await archive(created.id);

    // Not the revision date: the archive is the user's own, as the folder is.
    expect(archived).toEqual({ ...created, archivedDate: LATER });
    expect(await read(created.id)).toEqual(archived);
    expect((await synced()).ciphers).toEqual(expect.arrayContaining([other, archived]));
    expect(await revisionDate()).toBe(START + 5 * SECOND);

    at(10);
    expect(await unarchive(created.id)).toEqual(created);
    expect(await read(created.id)).toEqual(created);
    expect(await revisionDate()).toBe(START + 10 * SECOND);
  });

  it("that is archived goes to the trash and comes back to the archive", async () => {
    const { id } = await create();
    at(5);
    await archive(id);
    at(10);
    await trash(id);
    expect(await read(id)).toMatchObject({
      archivedDate: LATER,
      deletedDate: "2027-01-10T12:00:10.000Z",
    });

    expect(await restore(id)).toMatchObject({ archivedDate: LATER, deletedDate: null });
  });
});

describe("the archive date that a client sends", () => {
  const ARCHIVED = "2026-11-01T10:00:00.000Z";
  const edit = (id: string, change: object) =>
    succeed(send("PUT", `/api/ciphers/${id}`, { ...record, ...change }));

  it("is kept with a new record, and on an edit as it was or as it is now", async () => {
    const { id, ...created } = await create({ archivedDate: ARCHIVED });
    expect(created).toMatchObject({ archivedDate: ARCHIVED });

    expect(await edit(id, { archivedDate: ARCHIVED })).toMatchObject({ archivedDate: ARCHIVED });
    expect(await edit(id, { ArchivedDate: LATER })).toMatchObject({ archivedDate: LATER });
    expect(await edit(id, { archivedDate: null })).toMatchObject({ archivedDate: null });
    expect(await read(id)).toMatchObject({ archivedDate: null });
  });

  // The SDK and the Android app leave it out for a record that they do not know to be archived, as
  // when another device has archived it since their last sync.
  it.each([
    ["left out", undefined],
    ["one that cannot be read", "yesterday"],
  ])("leaves an archived record in the archive when it is %s", async (_, archivedDate) => {
    const { id } = await create();
    at(5);
    await archive(id);

    expect(await edit(id, { name: "new", archivedDate })).toMatchObject({
      name: "new",
      archivedDate: LATER,
    });
  });

  it("stays through a change of the folder or the favorite mark", async () => {
    const { id: folderId } = await createFolder();
    const { id } = await create({ archivedDate: ARCHIVED });

    await succeed(send("PUT", `/api/ciphers/${id}/partial`, { folderId: null, favorite: true }));
    await done(send("PUT", "/api/ciphers/move", { ids: [id], folderId }));

    expect(await read(id)).toMatchObject({ archivedDate: ARCHIVED, folderId, favorite: true });
  });
});

describe.each([
  {
    name: "a move to the trash",
    route: ["PUT", "/api/ciphers/delete"],
    before: {},
    after: { deletedDate: LATER, revisionDate: LATER },
    listed: false,
  },
  {
    name: "a restoration from the trash",
    route: ["PUT", "/api/ciphers/restore"],
    before: { deletedDate: "2027-01-10T12:00:00.000Z" },
    after: { deletedDate: null, revisionDate: LATER },
    listed: true,
  },
  {
    name: "a move to the archive",
    route: ["PUT", "/api/ciphers/archive"],
    before: {},
    after: { archivedDate: LATER },
    listed: true,
  },
  {
    name: "a return from the archive",
    route: ["PUT", "/api/ciphers/unarchive"],
    before: { archivedDate: "2027-01-10T12:00:00.000Z" },
    after: { archivedDate: null },
    listed: true,
  },
  {
    name: "a deletion for good",
    route: ["DELETE", "/api/ciphers"],
    before: {},
    after: undefined,
    listed: false,
  },
] as const)("$name of several records", ({ route: [method, path], before, after, listed }) => {
  /** A new record in the state that the change is for. */
  const prepare = async (change: object = {}, sessionToken = token) => {
    const { id } = await succeed(
      callApi("/api/ciphers", sessionToken, { ...record, ...change }, "POST"),
    );
    if ("deletedDate" in before) {
      await done(callApi(`/api/ciphers/${id}/delete`, sessionToken, undefined, "PUT"));
    }
    if ("archivedDate" in before) {
      await succeed(callApi(`/api/ciphers/${id}/archive`, sessionToken, undefined, "PUT"));
    }
    const prepared = await succeed(callApi(`/api/ciphers/${id}`, sessionToken));
    expect(prepared).toMatchObject(before);
    return prepared;
  };

  it("changes those that exist, however many they are, and no others", async () => {
    const { id: folderId } = await createFolder();
    const first = await prepare({ folderId, favorite: true });
    const kept = await prepare();
    // D1 takes 100 bound parameters per query.
    const missing = Array.from({ length: 101 }, () => crypto.randomUUID());
    const second = await prepare();
    at(5);

    const response = send(method, path, { ids: [first.id, ...missing, second.id] });

    const changed = after ? [first, second].map((item) => ({ ...item, ...after })) : [];
    if (listed) {
      const answer = await succeed<{ data: Item[] }>(response);
      expect(answer).toEqual({ data: expect.any(Array), object: "list", continuationToken: null });
      expect(answer.data).toHaveLength(2);
      expect(answer.data).toEqual(expect.arrayContaining(changed));
    } else {
      await done(response);
    }
    const { ciphers } = await synced();
    expect(ciphers).toHaveLength(changed.length + 1);
    expect(ciphers).toEqual(expect.arrayContaining([kept, ...changed]));
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it("changes nothing when one of them is another user's", async () => {
    const own = await prepare();
    await register((emailToken) => v2Registration(emailToken, "bob@example.com"));
    const bob = (await signIn({ username: "bob@example.com" })).access_token;
    const bobs = await prepare({}, bob);
    at(5);

    await refused(send(method, path, { ids: [own.id, bobs.id] }), 404, "Resource not found.");

    expect(await read(own.id)).toEqual(own);
    expect(await succeed(callApi(`/api/ciphers/${bobs.id}`, bob))).toEqual(bobs);
    expect(await revisionDate()).toBe(START);
  });

  it("asked for again changes nothing, and the clients need not sync", async () => {
    const { id } = await prepare();
    at(5);
    expect((await send(method, path, { ids: [id] })).status).toBe(200);
    const current = await synced();
    at(10);

    expect((await send(method, path, { ids: [id] })).status).toBe(200);

    expect(await synced()).toEqual(current);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });
});

describe("emptying the vault", () => {
  const purge = (body: object, query = "") => send("POST", `/api/ciphers/purge${query}`, body);
  const confirmed = { masterPasswordHash: CLIENT_HASH };

  const fill = async () => {
    const { id: folderId } = await createFolder();
    await create({ folderId, favorite: true });
    await trash((await create()).id);
    await archive((await create()).id);
    return synced();
  };

  it("deletes every record, in the trash and the archive too, and every folder", async () => {
    await fill();
    await register((emailToken) => v2Registration(emailToken, "bob@example.com"));
    const bob = (await signIn({ username: "bob@example.com" })).access_token;
    const bobs = await succeed(callApi("/api/ciphers", bob, record));
    at(5);

    await done(purge(confirmed));

    expect(await synced()).toMatchObject({ ciphers: [], folders: [] });
    expect(await succeed(callApi(`/api/ciphers/${bobs.id}`, bob))).toEqual(bobs);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
    // The account itself stays as it was.
    await signIn();
  });

  it("deletes the folders of a vault with no records", async () => {
    await createFolder();
    at(5);

    await done(purge(confirmed));

    expect(await synced()).toMatchObject({ folders: [] });
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it.each([
    ["a wrong password", { masterPasswordHash: "d3Jvbmc=" }, "", 400, "Invalid password"],
    // The clients ask for it to empty the vault of an organization, and nobody has one.
    ["an organization", confirmed, `?organizationId=${MISSING}`, 404, "Resource not found."],
  ])("is refused with %s, and changes nothing", async (_, body, query, status, message) => {
    const before = await fill();
    at(5);

    await refused(purge(body, query), status, message);

    expect(await synced()).toEqual(before);
    expect(await revisionDate()).toBe(START);
  });

  it("is refused without a password, and changes nothing", async () => {
    const before = await fill();

    const response = await purge({});

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain("masterPasswordHash");
    expect(await synced()).toEqual(before);
  });
});

describe("the nightly job", () => {
  const DAY = 24 * 60 * 60 * SECOND;
  const runAt = (time: number) => runNightlyJobs(env.DB, new Date(time));

  it("deletes for good what has been in the trash for 30 days, and nothing else", async () => {
    const { id: folderId } = await createFolder();
    const old = await create({ folderId, favorite: true });
    const oldArchived = await create();
    const active = await create();
    const archived = await archive((await create()).id);
    const restored = await create();
    await archive(oldArchived.id);
    for (const { id } of [old, oldArchived, restored]) await trash(id);
    const recent = await create();
    at(5);
    await trash(recent.id);
    const kept = [active, archived, await restore(restored.id), await read(recent.id)];
    at(10);

    await runAt(START + 30 * DAY);

    const { ciphers, folders } = await synced();
    expect(ciphers).toHaveLength(kept.length);
    expect(ciphers).toEqual(expect.arrayContaining(kept));
    expect(folders).toHaveLength(1);
    // Or the clients would not sync, and would go on showing the records.
    expect(await revisionDate()).toBe(START + 10 * SECOND);
  });

  it("leaves a vault with nothing that old as it is, and its clients need not sync", async () => {
    await trash((await create()).id);
    const before = await synced();
    await register((emailToken) => v2Registration(emailToken, "bob@example.com"));
    const bob = (await signIn({ username: "bob@example.com" })).access_token;
    const bobs = await succeed(callApi("/api/ciphers", bob, record));
    at(5);

    await runAt(START + 30 * DAY - 1);
    expect(await synced()).toEqual(before);
    expect(await revisionDate()).toBe(START);

    await runAt(START + 30 * DAY);
    expect((await synced()).ciphers).toEqual([]);
    expect(await succeed(callApi(`/api/ciphers/${bobs.id}`, bob))).toEqual(bobs);
    expect(await succeed(callApi("/api/accounts/revision-date", bob))).toBe(START);
  });
});

// The iPhone app asks so: ArchiveCipherRequest.swift of bitwarden/ios.
it("a path with a slash at the end is the same as without it", async () => {
  const { id } = await create();

  expect(await succeed(send("PUT", `/api/ciphers/${id}/archive/`))).toMatchObject({
    archivedDate: "2027-01-10T12:00:00.000Z",
  });
  expect(await succeed(send("PUT", `/api/ciphers/${id}/unarchive/`))).toMatchObject({
    archivedDate: null,
  });
});
