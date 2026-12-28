import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Not the package's index, which would load the WASM of the SDK.
import { SECTIONS } from "../../../packages/crypto/src/record-shape";
import { messageOf, register, toPascalCase } from "./accounts";
import { callApi, claimsOf, signIn } from "./sign-in";

// The requests have the shape that the official clients send: libs/common/src/vault/models/request/
// cipher.request.ts of bitwarden/clients and CipherJsonRequest.kt of bitwarden/android. The
// ciphertext is made up.

const START = Date.parse("2027-01-10T12:00:00Z");
const SECOND = 1000;

const login = {
  type: 1,
  name: "encrypted-name",
  notes: "encrypted-notes",
  key: "wrapped-record-key",
  reprompt: 1,
  login: {
    username: "encrypted-username",
    password: "encrypted-password",
    passwordRevisionDate: "2026-12-01T10:00:00.000Z",
    totp: null,
    autofillOnPageLoad: null,
    uris: [{ uri: "encrypted-uri", match: 0, uriChecksum: "encrypted-checksum" }],
    fido2Credentials: [{ credentialId: "encrypted-id", counter: "encrypted-counter" }],
  },
  fields: [{ type: 0, name: "encrypted-label", value: "encrypted-value", linkedId: null }],
  passwordHistory: [{ password: "encrypted-old", lastUsedDate: "2026-11-01T10:00:00.000Z" }],
};

const RECORDS = {
  login,
  "secure note": { type: 2, name: "encrypted-name", secureNote: { type: 0 } },
  card: { type: 3, name: "encrypted-name", card: { number: "encrypted-number", brand: null } },
  identity: { type: 4, name: "encrypted-name", identity: { firstName: "encrypted-first" } },
  "SSH key": {
    type: 5,
    name: "encrypted-name",
    sshKey: { privateKey: "private", publicKey: "public", keyFingerprint: "fingerprint" },
  },
};

/** The content of a record of a v2 account is one sealed string. */
const sealed = {
  type: 1,
  name: null,
  login: null,
  data: JSON.stringify({ format_version: 1, blob: "sealed" }),
};

/** What the client adds to the content. None of it is kept in the record. */
const envelope = {
  organizationId: null,
  folderId: null,
  favorite: false,
  archivedDate: null,
  attachments2: {},
  lastKnownRevisionDate: null,
};

type Answer = Record<string, unknown> & { id: string; revisionDate: string };

let token: string;

const send = (method: string, path: string, body?: object, sessionToken = token) =>
  callApi(path, sessionToken, body, method);

const succeed = async <T = Answer>(response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  return answer.json<T>();
};

const create = (body: object = login) =>
  succeed(send("POST", "/api/ciphers", { ...body, ...envelope }));
const read = (id: string) => succeed(send("GET", `/api/ciphers/${id}`));
const synced = async () =>
  (await succeed<{ ciphers: Answer[] }>(send("GET", "/api/sync?excludeDomains=true"))).ciphers;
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

describe.each(Object.entries({ ...RECORDS, "sealed record": sealed }))("a %s", (_, content) => {
  it("is created, and then read, listed and synced as it was sent", async () => {
    const created = await create(content);

    // The fields of the answer are those of Vaultwarden 1.38.0 (src/db/models/cipher.rs).
    expect(created).toEqual({
      notes: null,
      key: null,
      reprompt: 0,
      fields: null,
      passwordHistory: null,
      login: null,
      secureNote: null,
      card: null,
      identity: null,
      sshKey: null,
      bankAccount: null,
      driversLicense: null,
      passport: null,
      ...content,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      creationDate: "2027-01-10T12:00:00.000Z",
      revisionDate: "2027-01-10T12:00:00.000Z",
      deletedDate: null,
      archivedDate: null,
      organizationId: null,
      collectionIds: [],
      folderId: null,
      favorite: false,
      attachments: null,
      organizationUseTotp: true,
      edit: true,
      viewPassword: true,
      permissions: { delete: true, restore: true },
      object: "cipherDetails",
    });
    expect(await read(created.id)).toEqual(created);
    expect(await succeed(send("GET", `/api/ciphers/${created.id}/details`))).toEqual(created);
    expect(await succeed(send("GET", "/api/ciphers"))).toEqual({
      data: [created],
      object: "list",
      continuationToken: null,
    });
    expect(await synced()).toEqual([created]);
  });
});

const edit = (id: string, body: object) =>
  send("PUT", `/api/ciphers/${id}`, { ...envelope, ...body });

const refused = async (response: Response, status: number, message: string) => {
  expect(response.status).toBe(status);
  expect(await messageOf(response)).toBe(message);
};

describe("an edit", () => {
  it.each(Object.entries(RECORDS))("replaces the content of a %s", async (_, content) => {
    const { id } = await create({ ...content, newField: "old" });
    vi.setSystemTime(START + 10 * SECOND);

    const edited = await succeed(edit(id, { ...content, name: "encrypted-new-name" }));

    expect(edited).toMatchObject({
      ...content,
      id,
      name: "encrypted-new-name",
      creationDate: "2027-01-10T12:00:00.000Z",
      revisionDate: "2027-01-10T12:00:10.000Z",
    });
    expect(edited).not.toHaveProperty("newField");
    expect(await read(id)).toEqual(edited);
    expect(await synced()).toEqual([edited]);
  });

  it("leaves the other records alone", async () => {
    const other = await create(RECORDS.card);
    const { id } = await create();

    await succeed(edit(id, { ...login, name: "encrypted-new-name" }));

    expect(await read(other.id)).toEqual(other);
  });

  it("from a copy that is out of date is refused, and changes nothing", async () => {
    const { id, revisionDate: lastKnownRevisionDate } = await create();
    vi.setSystemTime(START + 2 * SECOND);
    const current = await succeed(edit(id, { ...login, name: "first", lastKnownRevisionDate }));
    vi.setSystemTime(START + 9 * SECOND);

    const response = await edit(id, { ...login, name: "second", lastKnownRevisionDate });

    await refused(
      response,
      400,
      "The client copy of this cipher is out of date. Resync the client and try again.",
    );
    expect(await read(id)).toEqual(current);
    expect(await revisionDate()).toBe(START + 2 * SECOND);
  });

  // Clients and servers keep the date with a different precision, so Vaultwarden forgives a second.
  it.each([
    ["an up-to-date copy", 2000],
    ["a copy that is out of date by under two seconds", 1],
    ["a copy with a date that cannot be read", "yesterday"],
    ["a copy with no date", null],
  ])("from %s is taken", async (_, known) => {
    const { id } = await create();
    vi.setSystemTime(START + 2000);
    await succeed(edit(id, { ...login, name: "first" }));
    const lastKnownRevisionDate =
      typeof known === "number" ? new Date(START + known).toISOString() : known;

    const edited = await succeed(edit(id, { ...login, name: "second", lastKnownRevisionDate }));

    expect(edited.name).toBe("second");
  });

  it("at the same moment as another leaves one of the two whole", async () => {
    const { id, revisionDate: lastKnownRevisionDate } = await create();

    const edits = await Promise.all(
      ["first", "second"].map((text) =>
        succeed(edit(id, { ...login, name: text, notes: text, lastKnownRevisionDate })),
      ),
    );

    expect(edits).toContainEqual(await read(id));
  });
});

describe("the revision date of the user", () => {
  it("moves when a record is created and when it is edited, and not when it is read", async () => {
    vi.setSystemTime(START + 10 * SECOND);
    const { id } = await create();
    expect(await revisionDate()).toBe(START + 10 * SECOND);

    vi.setSystemTime(START + 20 * SECOND);
    await read(id);
    await synced();
    expect(await revisionDate()).toBe(START + 10 * SECOND);

    await succeed(edit(id, login));
    expect(await revisionDate()).toBe(START + 20 * SECOND);
  });
});

describe("fields", () => {
  const unknown = {
    newField: { Inner: [{ Deep: 1, deep: 2 }], other: null },
    newList: ["Text", 0, false],
  };
  const newer = {
    ...login,
    ...unknown,
    login: {
      ...login.login,
      ...unknown,
      uris: [{ ...login.login.uris[0], ...unknown }],
      fido2Credentials: [{ ...login.login.fido2Credentials[0], ...unknown }],
    },
    fields: [{ ...login.fields[0], ...unknown }],
    passwordHistory: [{ ...login.passwordHistory[0], ...unknown }],
  };

  it("that the server does not know come back unchanged, wherever they are", async () => {
    const created = await create(newer);

    expect(created).toMatchObject(newer);
    expect((await synced())[0]).toEqual(created);
    expect(await succeed(edit(created.id, newer))).toMatchObject(newer);
  });

  // As toPascalCase, but it leaves the inside of the unknown fields as it is.
  const inPascalCase = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(inPascalCase);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([name, field]) => [
        name.charAt(0).toUpperCase() + name.slice(1),
        Object.hasOwn(unknown, name) ? field : inPascalCase(field),
      ]),
    );
  };

  it("are taken in PascalCase and come back in camelCase", async () => {
    const created = await succeed(send("POST", "/api/ciphers", inPascalCase(newer) as object));
    expect(created).toMatchObject(newer);

    const edited = await succeed(
      send("PUT", `/api/ciphers/${created.id}`, inPascalCase(newer) as object),
    );
    expect(edited).toEqual({ ...created, revisionDate: edited.revisionDate });
  });

  it.each(Object.entries(RECORDS))("of a %s are taken in PascalCase", async (_, content) => {
    const body = inPascalCase(content) as object;

    expect(await succeed(send("POST", "/api/ciphers", body))).toMatchObject(content);
  });

  it.each(Object.entries(SECTIONS))(
    "of type %s, known to the crypto package, are taken in PascalCase inside %s",
    async (type, section) => {
      const content = { type: Number(type), name: "encrypted-name", [section]: { someField: "x" } };
      const body = inPascalCase(content) as object;

      expect(await succeed(send("POST", "/api/ciphers", body))).toMatchObject(content);
    },
  );

  it("that are the server's to say cannot be set", async () => {
    const claimed = {
      id: "00000000-0000-4000-8000-000000000000",
      creationDate: "2001-01-01T00:00:00.000Z",
      revisionDate: "2001-01-01T00:00:00.000Z",
      deletedDate: "2001-01-01T00:00:00.000Z",
      collectionIds: ["1"],
      attachments: { "1": "name" },
      edit: false,
      viewPassword: false,
      object: "other",
    };
    const plain = await create();

    const created = await create({ ...login, ...claimed, ...(toPascalCase(claimed) as object) });

    expect(created).toEqual({ ...plain, id: created.id });
    expect(created.id).not.toBe(claimed.id);
  });

  it("of one user, favorite and archived, are answered as not set", async () => {
    const own = { favorite: true, archivedDate: "2027-01-10T12:00:00.000Z" };

    const created = await succeed(send("POST", "/api/ciphers", { ...login, ...own }));

    expect(created).toMatchObject({ favorite: false, archivedDate: null });
  });
});

describe("a record is refused", () => {
  const USER_KEY_ID = "5236cc3bb8b0878ad972f6897581402c";
  const NO_ORGANIZATION = "You don't have permission to add item to organization";
  const OTHER_USER = "Cipher was not encrypted for the current user. Please try again.";
  const OTHER_KEY = "Cipher was not encrypted with the current user key. Please try again.";
  const ID = "bc020600-0000-4000-8000-000000000000";

  it.each([
    ["of an unknown type", { type: 9 }, "type: Invalid type"],
    ["without the content of its type", { login: null }, "Data missing"],
    ["with the content of another type", { type: 3 }, "Data missing"],
    ["without a name", { name: " " }, "The Name field is required."],
    ["with a folder, as there are none", { folderId: ID }, "Invalid folder"],
    ["of an organization", { organizationId: ID }, NO_ORGANIZATION],
    ["of an organization, from an iPhone", { organizationID: ID }, NO_ORGANIZATION],
    ["encrypted for another user", { encryptedFor: ID }, OTHER_USER],
    ["encrypted with another key", { encryptedByKeyId: "0".repeat(32) }, OTHER_KEY],
  ])("%s", async (_, change, message) => {
    const current = await create();

    await refused(await send("POST", "/api/ciphers", { ...login, ...change }), 400, message);
    await refused(await edit(current.id, { ...login, ...change }), 400, message);

    expect(await synced()).toEqual([current]);
  });

  it("but not when it is encrypted for this user with the key of this user", async () => {
    const encryptedFor = claimsOf(token).sub;

    const created = await create({ ...login, encryptedFor, encryptedByKeyId: USER_KEY_ID });

    expect(created).not.toHaveProperty("encryptedFor");
    expect(created).not.toHaveProperty("encryptedByKeyId");
  });

  // D1 has a limit of 2,000,000 bytes, and a letter of "я" is two of them.
  it.each([
    ["in one-byte letters", "a".repeat(2_000_000)],
    ["in two-byte letters", "я".repeat(1_000_000)],
    ["far over the limit", "a".repeat(5_000_000)],
  ])("over the limit of a D1 row, %s", async (_, notes) => {
    const current = await create();

    const responses = [
      await send("POST", "/api/ciphers", { ...login, notes }),
      await edit(current.id, { ...login, notes }),
    ];

    for (const response of responses) {
      // The Android app shows the message of a 400 only.
      expect(response.status).toBe(400);
      expect(await messageOf(response)).toContain("too large");
    }
    expect(await synced()).toEqual([current]);
  });

  it("but not just under that limit", async () => {
    const notes = "я".repeat(999_000);

    const { id } = await create({ ...login, notes });

    expect((await read(id)).notes).toBe(notes);
  });
});
