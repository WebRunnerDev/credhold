import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageOf, register } from "./accounts";
import { callApi, signIn } from "./sign-in";

// The requests have the shape that the official clients send: libs/common/src/vault/models/request/
// folder.request.ts of bitwarden/clients and CipherBulkMoveRequestModel of bitwarden/sdk-internal.
// The ciphertext is made up.

const START = Date.parse("2027-01-10T12:00:00Z");
const SECOND = 1000;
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

const refused = async (request: Promise<Response>, status: number, message: string) => {
  const response = await request;
  expect(response.status).toBe(status);
  expect(await messageOf(response)).toBe(message);
};

const createFolder = (name = "encrypted-folder") => succeed(send("POST", "/api/folders", { name }));
const synced = () =>
  succeed<{ folders: Item[]; ciphers: Item[] }>(send("GET", "/api/sync?excludeDomains=true"));
const revisionDate = () => succeed<number>(send("GET", "/api/accounts/revision-date"));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await register();
  token = (await signIn()).access_token;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a folder", () => {
  it("is created, and then read, listed and synced", async () => {
    vi.setSystemTime(START + SECOND);

    const created = await createFolder();

    // The fields of the answer are those of Vaultwarden 1.38.0 (src/db/models/folder.rs).
    expect(created).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: "encrypted-folder",
      revisionDate: "2027-01-10T12:00:01.000Z",
      object: "folder",
    });
    expect(await succeed(send("GET", `/api/folders/${created.id}`))).toEqual(created);
    expect(await succeed(send("GET", "/api/folders"))).toEqual({
      data: [created],
      object: "list",
      continuationToken: null,
    });
    expect((await synced()).folders).toEqual([created]);
    expect(await revisionDate()).toBe(START + SECOND);
  });

  it("is renamed", async () => {
    const other = await createFolder("encrypted-other");
    const { id } = await createFolder();
    vi.setSystemTime(START + SECOND);

    const renamed = await succeed(send("PUT", `/api/folders/${id}`, { name: "encrypted-new" }));

    expect(renamed).toEqual({
      id,
      name: "encrypted-new",
      revisionDate: "2027-01-10T12:00:01.000Z",
      object: "folder",
    });
    expect(await succeed(send("GET", `/api/folders/${id}`))).toEqual(renamed);
    expect(await succeed(send("GET", `/api/folders/${other.id}`))).toEqual(other);
    expect(await revisionDate()).toBe(START + SECOND);
  });

  it("is deleted", async () => {
    const other = await createFolder("encrypted-other");
    const { id } = await createFolder();
    vi.setSystemTime(START + SECOND);

    await done(send("DELETE", `/api/folders/${id}`));

    await refused(send("GET", `/api/folders/${id}`), 404, "Resource not found.");
    expect((await synced()).folders).toEqual([other]);
    expect(await revisionDate()).toBe(START + SECOND);
  });

  it("keeps the fields that the server does not know, and takes names in PascalCase", async () => {
    const newField = { Inner: [1] };

    const created = await succeed(
      send("POST", "/api/folders", { Name: "encrypted-folder", NewField: newField, Id: MISSING }),
    );

    expect(created).toMatchObject({ name: "encrypted-folder", newField });
    expect(created.id).not.toBe(MISSING);
    expect((await synced()).folders).toEqual([created]);
  });

  it.each([{}, { name: null }, { name: " " }])("is refused with %j for a name", async (body) => {
    const folder = await createFolder();

    for (const [method, path] of [
      ["POST", "/api/folders"],
      ["PUT", `/api/folders/${folder.id}`],
    ] as const) {
      await refused(send(method, path, body), 400, "The Name field is required.");
    }

    expect((await synced()).folders).toEqual([folder]);
  });

  it("is refused over the limit of a D1 row", async () => {
    const response = await send("POST", "/api/folders", { name: "я".repeat(1_000_000) });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain("too large");
    expect((await synced()).folders).toEqual([]);
  });
});

const record = {
  type: 1,
  name: "encrypted-name",
  login: { username: "encrypted-username" },
  favorite: false,
  folderId: null,
};

const create = (change: object = {}) =>
  succeed(send("POST", "/api/ciphers", { ...record, ...change }));
const read = (id: string) => succeed(send("GET", `/api/ciphers/${id}`));
const edit = (id: string, change: object) =>
  send("PUT", `/api/ciphers/${id}`, { ...record, ...change });

describe("the folder and the favorite mark of a record", () => {
  it("are set when it is created", async () => {
    const { id: folderId } = await createFolder();

    const created = await create({ folderId, favorite: true });

    expect(created).toMatchObject({ folderId, favorite: true });
    expect(await read(created.id)).toEqual(created);
    expect(await succeed(send("GET", "/api/ciphers"))).toMatchObject({ data: [created] });
    expect((await synced()).ciphers).toEqual([created]);
  });

  it("change with an edit of the record", async () => {
    const first = await createFolder("encrypted-first");
    const second = await createFolder("encrypted-second");
    const { id } = await create({ folderId: first.id });

    const edited = await succeed(edit(id, { folderId: second.id, favorite: true }));
    expect(edited).toMatchObject({ folderId: second.id, favorite: true });
    expect(await read(id)).toEqual(edited);

    const cleared = await succeed(edit(id, { folderId: "", favorite: false }));
    expect(cleared).toMatchObject({ folderId: null, favorite: false });
    expect(await read(id)).toEqual(cleared);
  });

  // The iPhone app leaves a folder of "none" out. Every client sends the favorite mark.
  it("when an edit does not name them: no folder, and the mark as it was", async () => {
    const { id: folderId } = await createFolder();
    const { id } = await create({ folderId, favorite: true });

    const edited = await succeed(edit(id, { folderId: undefined, favorite: undefined }));

    expect(edited).toMatchObject({ folderId: null, favorite: true });
    expect(await read(id)).toEqual(edited);
  });

  it("stay when an edit is refused as out of date", async () => {
    const { id: folderId } = await createFolder();
    const { id, revisionDate: lastKnownRevisionDate } = await create();
    vi.setSystemTime(START + 5 * SECOND);
    const current = await succeed(edit(id, { name: "first" }));

    const stale = { folderId, favorite: true, lastKnownRevisionDate };
    // At the moment of the edit that made it out of date, and later.
    for (const later of [0, SECOND]) {
      vi.setSystemTime(START + 5 * SECOND + later);
      expect((await edit(id, stale)).status).toBe(400);
    }

    expect(await read(id)).toEqual(current);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  // Another device deleted the folder, and this one has not synced since.
  it("when the folder does not exist: no folder, and the record is saved", async () => {
    const { id: folderId } = await createFolder();

    const created = await create({ folderId: MISSING, favorite: true });
    expect(created).toMatchObject({ folderId: null, favorite: true });
    expect(await read(created.id)).toEqual(created);

    const { id } = await create({ folderId });
    const edited = await succeed(edit(id, { name: "encrypted-new", folderId: MISSING }));
    expect(edited).toMatchObject({ name: "encrypted-new", folderId: null });
    expect(await read(id)).toEqual(edited);
  });

  it("does not outlive the folder, while the record does", async () => {
    const { id: folderId } = await createFolder();
    const created = await create({ folderId, favorite: true });

    await done(send("DELETE", `/api/folders/${folderId}`));

    expect((await synced()).ciphers).toEqual([{ ...created, folderId: null }]);
  });
});

describe("a partial edit", () => {
  const editPartly = (id: string, body: object) => send("PUT", `/api/ciphers/${id}/partial`, body);

  it("sets the folder and the favorite mark, and nothing else of the record", async () => {
    const { id: folderId } = await createFolder();
    const created = await create();
    const other = await create();
    vi.setSystemTime(START + 5 * SECOND);

    const edited = await succeed(editPartly(created.id, { folderId, favorite: true }));

    // The revision date of the record too: another client may be editing its content.
    expect(edited).toEqual({ ...created, folderId, favorite: true });
    expect(await read(created.id)).toEqual(edited);
    expect(await read(other.id)).toEqual(other);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it("takes the record out of its folder", async () => {
    const { id: folderId } = await createFolder();
    const { id } = await create({ folderId, favorite: true });

    // The iPhone app leaves the folder out.
    const edited = await succeed(editPartly(id, { Favorite: false }));

    expect(edited).toMatchObject({ folderId: null, favorite: false });
    expect(await read(id)).toEqual(edited);
  });

  it("puts the record in no folder when the folder does not exist", async () => {
    const { id: folderId } = await createFolder();
    const { id } = await create({ folderId });

    const edited = await succeed(editPartly(id, { folderId: MISSING, favorite: true }));

    expect(edited).toMatchObject({ folderId: null, favorite: true });
    expect(await read(id)).toEqual(edited);
  });

  it("is refused for a record that does not exist", async () => {
    vi.setSystemTime(START + SECOND);

    const request = editPartly(MISSING, { folderId: null, favorite: true });

    await refused(request, 404, "Resource not found.");
    expect(await revisionDate()).toBe(START);
  });

  it("is refused without the favorite mark, and changes nothing", async () => {
    const { id: folderId } = await createFolder();
    const created = await create({ folderId, favorite: true });

    const response = await editPartly(created.id, { folderId: null });

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain("favorite");
    expect(await read(created.id)).toEqual(created);
  });
});

describe("a move of several records", () => {
  const move = (body: object) => send("PUT", "/api/ciphers/move", body);

  // D1 takes 100 bound parameters per query.
  it("puts all of them in the folder, however many they are", async () => {
    const { id: folderId } = await createFolder();
    const favorite = await create({ favorite: true });
    const others = [];
    for (let count = 0; count < 120; count++) others.push(await create());
    const left = await create();
    vi.setSystemTime(START + 5 * SECOND);
    const moved = [favorite, ...others];

    await done(move({ ids: moved.map(({ id }) => id), folderId }));

    const { ciphers } = await synced();
    expect(ciphers).toHaveLength(122);
    expect(ciphers).toEqual(
      expect.arrayContaining([left, ...moved.map((record) => ({ ...record, folderId }))]),
    );
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it.each([{ folderId: null }, { folderId: "" }, {}])(
    "takes them out of their folders with %j",
    async (nowhere) => {
      const { id: folderId } = await createFolder();
      const first = await create({ folderId });
      const second = await create({ folderId });

      await done(move({ Ids: [first.id, second.id, first.id], ...nowhere }));

      for (const { id } of [first, second]) expect((await read(id)).folderId).toBeNull();
    },
  );

  it("moves none of them into a folder that does not exist", async () => {
    const { id: folderId } = await createFolder();
    const created = await create({ folderId });
    vi.setSystemTime(START + 5 * SECOND);

    await refused(move({ ids: [created.id], folderId: MISSING }), 400, "Invalid folder");

    expect(await read(created.id)).toEqual(created);
    expect(await revisionDate()).toBe(START);
  });

  // Another device deleted them, and this one has not synced since.
  it("skips the records that do not exist", async () => {
    const { id: folderId } = await createFolder();
    const created = await create();
    vi.setSystemTime(START + 5 * SECOND);

    await done(move({ ids: [MISSING, created.id], folderId }));

    expect((await synced()).ciphers).toEqual([{ ...created, folderId }]);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it("succeeds and changes nothing when none of them exists", async () => {
    const { id: folderId } = await createFolder();
    const created = await create();
    vi.setSystemTime(START + 5 * SECOND);

    await done(move({ ids: [MISSING], folderId }));

    expect((await synced()).ciphers).toEqual([created]);
    expect(await revisionDate()).toBe(START);
  });
});

describe("a deletion of several folders", () => {
  const deleteFolders = (ids: string[]) => send("DELETE", "/api/folders", { ids });

  it("deletes them and keeps their records", async () => {
    const [first, second, left] = [
      await createFolder(),
      await createFolder(),
      await createFolder(),
    ];
    const created = await create({ folderId: first.id });
    vi.setSystemTime(START + 5 * SECOND);

    await done(deleteFolders([first.id, second.id]));

    const { folders, ciphers } = await synced();
    expect(folders).toEqual([left]);
    expect(ciphers).toEqual([{ ...created, folderId: null }]);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  // Another device deleted them, and this one has not synced since.
  it("skips the folders that do not exist", async () => {
    const [folder, left] = [await createFolder(), await createFolder()];
    vi.setSystemTime(START + 5 * SECOND);

    await done(deleteFolders([MISSING, folder.id]));

    expect((await synced()).folders).toEqual([left]);
    expect(await revisionDate()).toBe(START + 5 * SECOND);
  });

  it("succeeds and changes nothing when none of them exists", async () => {
    const folder = await createFolder();
    vi.setSystemTime(START + 5 * SECOND);

    await done(deleteFolders([MISSING]));

    expect((await synced()).folders).toEqual([folder]);
    expect(await revisionDate()).toBe(START);
  });
});
