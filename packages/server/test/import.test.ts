import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register, v2Registration } from "./accounts";
import { callApi, signIn } from "./sign-in";

// The requests have the shape that the official clients send: libs/common/src/models/request/
// import-ciphers.request.ts of bitwarden/clients. The ciphertext is made up.

const START = Date.parse("2027-01-10T12:00:00Z");
const SECOND = 1000;
const BOB = "bob@example.com";

const login = (name: string) => ({
  type: 1,
  name,
  notes: null,
  key: "wrapped-record-key",
  reprompt: 0,
  login: { username: "encrypted-username", uris: [{ uri: "encrypted-uri", match: null }] },
  fields: null,
  passwordHistory: null,
  // What the clients send around the content of a record.
  folderId: null,
  favorite: false,
  organizationId: null,
  attachments: {},
  attachments2: {},
  lastKnownRevisionDate: null,
});
const note = (name: string) => ({ type: 2, name, secureNote: { type: 0 } });
const link = (record: number, folder: number) => ({ key: record, value: folder });

type Item = Record<string, unknown> & { id: string; name: string; folderId: string | null };

let token: string;

const succeed = async <T>(response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  return answer.json<T>();
};

const send = (body: object, sessionToken = token) =>
  callApi("/api/ciphers/import", sessionToken, body);

const importAll = async (
  ciphers: object[],
  folders: object[] = [],
  folderRelationships: object[] = [],
  sessionToken = token,
) => {
  const response = await send({ ciphers, folders, folderRelationships }, sessionToken);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("");
};

const synced = (sessionToken = token) =>
  succeed<{ ciphers: Item[]; folders: Item[] }>(
    callApi("/api/sync?excludeDomains=true", sessionToken),
  );
const revisionDate = () => succeed<number>(callApi("/api/accounts/revision-date", token));

/** The names of the records, each with the name of its folder. */
const recordsInFolders = async (sessionToken = token) => {
  const { ciphers, folders } = await synced(sessionToken);
  const nameOf = new Map(folders.map(({ id, name }) => [id, name]));
  return Object.fromEntries(
    ciphers.map(({ name, folderId }) => [name, folderId && nameOf.get(folderId)]),
  );
};

const folderNames = async () => (await synced()).folders.map(({ name }) => name).sort();

const createFolder = (name: string, sessionToken = token) =>
  succeed<Item>(callApi("/api/folders", sessionToken, { name }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await register();
  token = (await signIn()).access_token;
  vi.setSystemTime(START + SECOND);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("an import", () => {
  it("puts the records and the folders in the vault, each record in its folder", async () => {
    await importAll(
      [login("bank"), { ...note("plan"), favorite: true }, login("mail")],
      [{ name: "home" }, { name: "work", id: null }, { name: "empty" }],
      [link(0, 1), link(1, 0)],
    );

    expect(await recordsInFolders()).toEqual({ bank: "work", plan: "home", mail: null });
    expect(await folderNames()).toEqual(["empty", "home", "work"]);
    const { ciphers } = await synced();
    expect(ciphers.filter(({ favorite }) => favorite).map(({ name }) => name)).toEqual(["plan"]);
    expect(await revisionDate()).toBe(START + SECOND);
  });

  // The JSON file of an export has the date.
  it("puts an archived record in the archive", async () => {
    const archivedDate = "2026-11-01T10:00:00.000Z";

    await importAll([
      { ...login("bank"), archivedDate },
      { ...login("mail"), archivedDate: null },
    ]);

    const { ciphers } = await synced();
    expect(Object.fromEntries(ciphers.map((item) => [item.name, item.archivedDate]))).toEqual({
      bank: archivedDate,
      mail: null,
    });
  });

  it("keeps a record as if it had been saved alone, with the fields the server does not know", async () => {
    const newer = { ...login("bank"), newField: { Inner: [1] } };
    const alone = await succeed<Item>(callApi("/api/ciphers", token, newer));

    await importAll([newer]);

    const imported = (await synced()).ciphers.find(({ id }) => id !== alone.id);
    expect(imported).toEqual({ ...alone, id: imported?.id });
  });

  it("is taken in PascalCase", async () => {
    const response = await send({
      Ciphers: [{ Type: 2, Name: "plan", SecureNote: { Type: 0 } }],
      Folders: [{ Name: "home", Id: null }],
      FolderRelationships: [{ Key: 0, Value: 0 }],
    });

    expect(response.status).toBe(200);
    expect(await recordsInFolders()).toEqual({ plan: "home" });
    expect((await synced()).ciphers[0]).toMatchObject({ secureNote: { type: 0 } });
  });

  it("leaves what is already in the vault alone", async () => {
    await importAll([login("old")], [{ name: "home" }], [link(0, 0)]);
    const before = await synced();

    await importAll([login("new")], [{ name: "home" }], [link(0, 0)]);

    const after = await synced();
    expect(after.ciphers).toEqual(expect.arrayContaining(before.ciphers));
    expect(after.folders).toEqual(expect.arrayContaining(before.folders));
    expect(after.ciphers).toHaveLength(2);
    expect(after.folders).toHaveLength(2);
  });

  it("of more records and folders than fit in one statement comes in whole", async () => {
    const records = Array.from({ length: 101 }, (_, index) => login(`record ${index}`));
    const folders = Array.from({ length: 51 }, (_, index) => ({ name: `folder ${index}` }));

    await importAll(
      records,
      folders,
      records.map((_, index) => link(index, index % 51)),
    );

    expect(await recordsInFolders()).toEqual(
      Object.fromEntries(records.map(({ name }, index) => [name, `folder ${index % 51}`])),
    );
    expect(await folderNames()).toHaveLength(51);
  });

  it("of nothing changes nothing, and the clients need not sync", async () => {
    await importAll([]);

    expect(await synced()).toMatchObject({ ciphers: [], folders: [] });
    expect(await revisionDate()).toBe(START);
  });
});

describe("a folder with an id", () => {
  // The web sends the folder that the user has chosen to import into.
  it("of the user's own is used as it is, not made again", async () => {
    const home = await createFolder("home");

    await importAll([login("bank")], [{ name: "renamed", id: home.id }], [link(0, 0)]);

    expect(await recordsInFolders()).toEqual({ bank: "home" });
    expect((await synced()).folders).toEqual([home]);
  });

  // A file that was exported from another account keeps the ids of its folders.
  it.each(["of another user", "that does not exist", "that is no id at all"])(
    "%s is made anew",
    async (whose) => {
      await register((emailToken) => v2Registration(emailToken, BOB));
      const bob = (await signIn({ username: BOB })).access_token;
      const bobs = await createFolder("of Bob", bob);
      const before = await synced(bob);
      const id = {
        "of another user": bobs.id,
        "that does not exist": "bc020600-0000-4000-8000-000000000000",
      }[whose];

      await importAll([login("bank")], [{ name: "home", id: id ?? "" }], [link(0, 0)]);

      expect(await recordsInFolders()).toEqual({ bank: "home" });
      expect((await synced()).folders[0]?.id).not.toBe(id);
      expect(await synced(bob)).toEqual(before);
    },
  );

  it("on a record itself, from the account it was exported from, is ignored", async () => {
    const home = await createFolder("home");

    await importAll([{ ...login("bank"), folderId: home.id }]);

    expect(await recordsInFolders()).toEqual({ bank: null });
  });
});

describe("a relationship", () => {
  it("is overruled by a later one of the same record", async () => {
    await importAll(
      [login("bank")],
      [{ name: "first" }, { name: "second" }],
      [link(0, 0), link(0, 1)],
    );

    expect(await recordsInFolders()).toEqual({ bank: "second" });
  });

  it("with a record or a folder that is not in the import is ignored", async () => {
    await importAll([login("bank")], [{ name: "home" }], [link(1, 0), link(0, 1)]);

    expect(await recordsInFolders()).toEqual({ bank: null });
    expect(await folderNames()).toEqual(["home"]);
  });
});

describe("a refused import", () => {
  const good = login("good");
  const tooLarge = "x".repeat(2_000_000);

  /** The web and the CLI name the item by the key, and fail on a key that names none. */
  const refusal = async (body: object) => {
    const response = await send(body);
    const { message, validationErrors } = await response.json<{
      message: string;
      validationErrors: unknown;
    }>();
    return { status: response.status, message, validationErrors };
  };

  const expectNothingChanged = async () => {
    expect(await synced()).toMatchObject({ ciphers: [], folders: [] });
    expect(await revisionDate()).toBe(START);
  };

  it.each([
    [
      "a record too large to be stored",
      { ciphers: [good, { ...good, notes: tooLarge }] },
      "Ciphers[1]",
      "The record is too large to be stored",
    ],
    [
      "a folder too large to be stored",
      { folders: [{ name: "home" }, { name: tooLarge }] },
      "Folders[1]",
      "The folder is too large to be stored",
    ],
    [
      "a record without a name",
      { ciphers: [good, good, { ...good, name: "" }] },
      "Ciphers[2]",
      "The Name field is required.",
    ],
    [
      "a record of an unknown type",
      { ciphers: [good, { ...good, type: 99 }] },
      "Ciphers[1]",
      "ciphers.1.type: Invalid type",
    ],
    [
      "a folder without a name",
      { folders: [{ name: "home" }, { name: null }] },
      "Folders[1]",
      "The Name field is required.",
    ],
  ])("for %s names it, and changes nothing", async (_, change, item, message) => {
    const body = {
      ciphers: [good],
      folders: [{ name: "home" }],
      folderRelationships: [link(0, 0)],
    };

    expect(await refusal({ ...body, ...change })).toEqual({
      status: 400,
      message,
      validationErrors: { [item]: [message] },
    });
    await expectNothingChanged();
  });

  it.each([
    [
      "a relationship with no position",
      { folderRelationships: [{ key: -1, value: 0 }] },
      /^folderRelationships\.0\.key: /,
    ],
    ["no list of records", { ciphers: undefined }, /^ciphers: /],
    [
      "more records than an import may have",
      { ciphers: Array.from({ length: 7001 }, () => ({})) },
      /^ciphers: An import may have at most 7000 of them$/,
    ],
    [
      "a body over the limit",
      { ciphers: Array.from({ length: 9 }, () => ({ ...good, notes: tooLarge })) },
      /^The request is too large$/,
    ],
  ])("for %s gives only a message, and changes nothing", async (_, change, message) => {
    const body = { ciphers: [good], folders: [{ name: "home" }], folderRelationships: [] };

    expect(await refusal({ ...body, ...change })).toEqual({
      status: 400,
      message: expect.stringMatching(message),
      validationErrors: null,
    });
    await expectNothingChanged();
  });

  it("because the database fails on its last write changes nothing", async () => {
    await env.DB.exec(
      "CREATE TRIGGER fail BEFORE INSERT ON record_preferences BEGIN SELECT RAISE(ABORT, 'full'); END",
    );
    try {
      const body = {
        ciphers: [good],
        folders: [{ name: "home" }],
        folderRelationships: [link(0, 0)],
      };

      expect(await refusal(body)).toEqual({
        status: 500,
        message: "Internal server error",
        validationErrors: null,
      });
      await expectNothingChanged();
    } finally {
      await env.DB.exec("DROP TRIGGER fail");
    }
  });
});
