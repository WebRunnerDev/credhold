import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { damage, vector, vectors } from "../test/vectors";
import {
  type EncryptedRecord,
  type Folder,
  loadCrypto,
  type OpenAccount,
  RecordType,
  UnreadableDataError,
  type VaultRecord,
} from "./index";

const crypto = await loadCrypto();
const v1 = await crypto.openAccount(vector("v1-argon2id-password").account);
const v2 = await crypto.openAccount(vector("v2-argon2id-blob").account);
const versions: [string, OpenAccount][] = [
  ["v1", v1],
  ["v2", v2],
];

const common = {
  favorite: true,
  reprompt: 1,
  notes: "a note",
  fields: [{ name: "f", value: "", type: 0 }],
};
/** One record of every type, with every field filled in. */
const everyType: VaultRecord[] = [
  {
    ...common,
    type: RecordType.Login,
    name: "Login",
    id: "bc020600-0000-4000-8000-000000000001",
    folderId: "bc030600-0000-4000-8000-000000000001",
    creationDate: "2026-12-24T10:00:00.000Z",
    revisionDate: "2026-12-24T10:00:00.1234567Z",
    archivedDate: "2026-12-24T10:00:00Z",
    login: {
      username: "me",
      password: "p|ä\u{1f511}",
      passwordRevisionDate: "2026-12-24T10:00:00.000Z",
      totp: "otpauth://totp/x?secret=ABC",
      autofillOnPageLoad: false,
      httpAuthenticationEnabled: true,
      uris: [{ uri: "https://example.com", match: 0 }, { uri: "https://b.example.com" }],
      fido2Credentials: [
        {
          credentialId: "a5b1c2d3-0000-4000-8000-000000000000",
          keyType: "public-key",
          keyAlgorithm: "ECDSA",
          keyCurve: "P-256",
          keyValue: "private-key-of-the-passkey",
          rpId: "example.com",
          userHandle: "aGFuZGxl",
          userName: "me",
          counter: "3",
          rpName: "Example",
          userDisplayName: "Me",
          discoverable: "true",
          creationDate: "2026-12-24T10:00:00.000Z",
        },
      ],
    },
    fields: [
      { name: "text", value: "a", type: 0 },
      { name: "hidden", value: "b", type: 1 },
      { name: "flag", value: "true", type: 2 },
      { name: "linked", type: 3, linkedId: 100 },
    ],
    passwordHistory: [{ password: "old", lastUsedDate: "2025-01-01T00:00:00.000Z" }],
  },
  { ...common, type: RecordType.SecureNote, name: "Note", secureNote: { type: 0 } },
  {
    ...common,
    type: RecordType.Card,
    name: "Card",
    card: {
      cardholderName: "Me",
      brand: "Visa",
      number: "4111111111111111",
      expMonth: "1",
      expYear: "2030",
      code: "123",
    },
  },
  {
    ...common,
    type: RecordType.Identity,
    name: "Identity",
    identity: {
      title: "Dr",
      firstName: "A",
      middleName: "B",
      lastName: "C",
      address1: "1",
      address2: "2",
      address3: "3",
      city: "Almaty",
      state: "S",
      postalCode: "050000",
      country: "KZ",
      company: "Co",
      email: "a@example.com",
      phone: "+7",
      ssn: "1",
      username: "me",
      passportNumber: "N1",
      licenseNumber: "L1",
    },
  },
  {
    ...common,
    type: RecordType.SshKey,
    name: "SSH",
    sshKey: { privateKey: "private", publicKey: "ssh-ed25519 AAAA", keyFingerprint: "SHA256:abc" },
  },
  {
    ...common,
    type: RecordType.BankAccount,
    name: "Bank",
    bankAccount: {
      bankName: "Bank",
      nameOnAccount: "Me",
      accountType: "checking",
      accountNumber: "1",
      routingNumber: "2",
      branchNumber: "3",
      pin: "4",
      swiftCode: "5",
      iban: "6",
      bankContactPhone: "7",
    },
  },
  {
    ...common,
    type: RecordType.DriversLicense,
    name: "License",
    driversLicense: {
      firstName: "A",
      middleName: "B",
      lastName: "C",
      dateOfBirth: "1990-01-31",
      licenseNumber: "1",
      issuingCountry: "KZ",
      issuingState: "S",
      issueDate: "2020-01-31",
      expirationDate: "2030-01-31",
      issuingAuthority: "X",
      licenseClass: "B",
    },
  },
  {
    ...common,
    type: RecordType.Passport,
    name: "Passport",
    passport: {
      surname: "C",
      givenName: "A",
      dateOfBirth: "1990-01-31",
      sex: "F",
      birthPlace: "Almaty",
      nationality: "KZ",
      issuingCountry: "KZ",
      passportNumber: "N1",
      passportType: "P",
      nationalIdentificationNumber: "1",
      issuingAuthority: "X",
      issueDate: "2020-01-31",
      expirationDate: "2030-01-31",
    },
  },
];
const [fullLogin] = everyType as [VaultRecord];

/** Everything a value holds, without `null`, empty lists and what only the encrypted form has. */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([field, inner]) => {
        if (["key", "uriChecksum", "partial", "attachmentDecryptionFailures"].includes(field)) {
          return false;
        }
        // The SDK fills this one in when it opens the sealed content of a v2 record.
        if (field === "httpAuthenticationEnabled" && inner === false) return false;
        return inner !== null && !(Array.isArray(inner) && inner.length === 0);
      })
      .map(([field, inner]) => [field, comparable(inner)]),
  );
}

describe.each(vectors)("records of $name", ({ account, records, rawKeys }) => {
  it("decrypt to the content the SDK repository expects", async () => {
    const opened = await crypto.openAccount(account);
    for (const { encrypted, decrypted } of records) {
      const record = await opened.decryptRecord(encrypted);
      const { otherFields, ...content } = record;
      // The attachments stay encrypted; the rest of `otherFields` is not encrypted at all.
      const { attachments: expected, ...rest } = decrypted;
      const { attachments, ...others } = otherFields ?? {};
      expect(comparable({ ...content, ...others })).toEqual(comparable(rest));
      expect(attachments ?? []).toEqual(encrypted.attachments ?? []);
      expect(((attachments ?? []) as []).length).toBe(((expected ?? []) as []).length);
    }
  });

  it("stay the same when saved, and show no raw key", async () => {
    const opened = await crypto.openAccount(account);
    for (const { encrypted } of records) {
      const record = await opened.decryptRecord(encrypted);
      const saved = await opened.encryptRecord(record);
      const again = await opened.decryptRecord(JSON.parse(JSON.stringify(saved)));
      // The key of the record comes back wrapped anew, so its text differs.
      expect(comparable(withoutAttachments(again))).toEqual(comparable(withoutAttachments(record)));
      for (const key of rawKeys) expect(JSON.stringify([record, saved, again])).not.toContain(key);
    }
  });
});

const withoutAttachments = ({ otherFields, ...record }: VaultRecord) => ({
  ...record,
  otherFields: { ...otherFields, attachments: undefined },
});

describe.each(versions)("a record in a %s account", (version, account) => {
  it.each(everyType)("keeps every field of type $type", async (record) => {
    const encrypted = await account.encryptRecord(record);
    const { key, ...decrypted } = await account.decryptRecord(encrypted);
    expect(decrypted).toEqual(record);
    expect(key).toBe(encrypted.key);
    const plain = JSON.stringify(encrypted);
    for (const secret of ["a note", record.name, "4111111111111111", "private", "old"]) {
      expect(plain).not.toContain(`"${secret}"`);
    }
    expect(typeof encrypted.data).toBe(version === "v2" ? "string" : "undefined");
  });

  it("keeps the fields it does not know, except inside sealed content, through an edit", async () => {
    const encrypted = await account.encryptRecord(fullLogin);
    const login = (encrypted.login ?? {}) as { uris?: object[] };
    const uris = login.uris ?? [{}, {}];
    const received: EncryptedRecord = {
      ...encrypted,
      object: "cipherDetails",
      edit: true,
      collectionIds: [],
      newField: { nested: ["2.unknown", null] },
      login: { ...login, newInLogin: "2.x", uris: [uris[0], { ...uris[1], newInUri: 7 }] },
    };
    const record = await account.decryptRecord(received);
    expect(record.login?.uris).toEqual([
      { uri: "https://example.com", match: 0 },
      { uri: "https://b.example.com", otherFields: { newInUri: 7 } },
    ]);

    // The first address is removed, so the unknown field has to move with the second one.
    const edited = structuredClone(record);
    edited.name = "Edited";
    edited.login?.uris?.shift();
    const saved = await account.encryptRecord(edited);
    expect(saved).toMatchObject({
      object: "cipherDetails",
      edit: true,
      newField: { nested: ["2.unknown", null] },
      login: { newInLogin: "2.x", uris: [{ newInUri: 7 }] },
    });
    const { key, ...again } = await account.decryptRecord(saved);
    expect(key).toBeTruthy();
    expect({ ...again, key: edited.key }).toEqual(edited);
  });

  it.each([
    [[{ match: 1 }]],
    [[{}]],
    [[{ uri: "https://a.example.com" }, { match: 1 }]],
    [[{ match: 0 }, { uri: "https://a.example.com", match: 2 }, {}, { uri: "" }]],
  ])("keeps login addresses that are not filled in: %j", async (uris) => {
    const record = { ...fullLogin, login: { uris } };
    const { login } = await account.decryptRecord(await account.encryptRecord(record));
    expect(login).toEqual({ uris });
  });

  it("refuses a field that it would lose", async () => {
    const extra = { ...fullLogin, login: { ...fullLogin.login, pasword: "typo" } };
    await expect(account.encryptRecord(extra as VaultRecord)).rejects.toThrow("pasword");
    await expect(account.encryptRecord({ ...fullLogin, plan: 1 } as VaultRecord)).rejects.toThrow(
      "plan",
    );
  });

  it("treats an empty TOTP as absent", async () => {
    const record = { ...fullLogin, login: { username: "u", totp: "" } };
    const { login } = await account.decryptRecord(await account.encryptRecord(record));
    expect(login).toEqual({ username: "u" });
  });

  it.each([
    ["match", { login: { uris: [{ uri: "https://a.example.com", match: 987654 }] } }],
    ["type", { type: 987654 }],
    ["date", { login: { passwordRevisionDate: "987654" } }],
    ["linkedId", { fields: [{ type: 3, linkedId: 987654 }] }],
    ["reprompt", { reprompt: 987654 }],
    ["password", { login: { password: 987654 } }],
  ])("does not repeat a value that it refuses: %s", async (_, wrong) => {
    const record = { ...fullLogin, ...wrong } as unknown as VaultRecord;
    const error = await account.encryptRecord(record).catch((error) => error);
    expect(error).toBeInstanceOf(TypeError);
    expect(inspect(error)).not.toContain("987654");
  });

  it("does not repeat a folder name that it refuses", async () => {
    const folder = { name: 987654 } as unknown as Folder;
    const error = await account.encryptFolder(folder).catch((error) => error);
    expect(error).toBeInstanceOf(TypeError);
    expect(inspect(error)).not.toContain("987654");
  });

  it("refuses records of an organization", async () => {
    const organizationId = "bc056400-0000-4000-8000-000000000000";
    const encrypted = await account.encryptRecord(fullLogin);
    await expect(account.decryptRecord({ ...encrypted, organizationId })).rejects.toThrow(
      "organization",
    );
    await expect(
      account.encryptRecord({ ...fullLogin, otherFields: { organizationId } }),
    ).rejects.toThrow("organization");
  });

  it("does not open in another account", async () => {
    const other = account === v1 ? v2 : v1;
    const encrypted = await account.encryptRecord(fullLogin);
    await expect(other.decryptRecord(encrypted)).rejects.toBeInstanceOf(UnreadableDataError);
  });
});

describe("a damaged record", () => {
  it("is refused whichever encrypted value is damaged (v1)", async () => {
    let damaged = 0;
    for (const record of everyType) {
      const encrypted = await v1.encryptRecord(record);
      await expect(v1.decryptRecord(encrypted)).resolves.toBeDefined();
      for (const path of encryptedValues(encrypted)) {
        const copy = structuredClone(encrypted);
        const field = path.pop() as string;
        // biome-ignore lint/suspicious/noExplicitAny: walks JSON by path
        const parent = path.reduce((value: any, step) => value[step], copy);
        parent[field] = damage(parent[field]);
        await expect(
          v1.decryptRecord(copy),
          `${record.name}: ${[...path, field].join(".")}`,
        ).rejects.toBeInstanceOf(UnreadableDataError);
        damaged++;
      }
    }
    expect(damaged).toBeGreaterThan(80);
  });

  it("is told apart from one with a login address that is not filled in (v1)", async () => {
    const uri = "https://a.example.com";
    const encrypted = await v1.encryptRecord({ ...fullLogin, login: { uris: [{ uri }] } });
    const [good] = (encrypted.login as { uris: [{ uri: string; uriChecksum: string }] }).uris;
    const empty = { uri: null, match: null, uriChecksum: null };
    const open = async (...uris: object[]) =>
      (await v1.decryptRecord({ ...encrypted, login: { uris } })).login?.uris;

    expect(await open({ uri: null, match: null })).toEqual([{}]);
    expect(await open(empty, good, { ...empty, newInUri: 7 })).toEqual([
      {},
      { uri },
      { otherFields: { newInUri: 7 } },
    ]);
    for (const lost of [
      { ...good, uri: damage(good.uri) },
      { ...good, uri: null },
      { ...good, uriChecksum: null },
      { ...good, uriChecksum: good.uri },
    ]) {
      await expect(open(empty, lost)).rejects.toBeInstanceOf(UnreadableDataError);
      await expect(open(good, lost, empty)).rejects.toBeInstanceOf(UnreadableDataError);
    }
  });

  it("is refused when the sealed content is damaged (v2)", async () => {
    const encrypted = await v2.encryptRecord(fullLogin);
    const data = JSON.parse(String(encrypted.data));
    const envelope = `${data.envelope.slice(0, -8)}AAAAAAA=`;
    const copy = { ...encrypted, data: JSON.stringify({ ...data, envelope }) };
    await expect(v2.decryptRecord(copy)).rejects.toBeInstanceOf(UnreadableDataError);
  });

  it("is not confused with a value that is empty", async () => {
    const record = { ...fullLogin, login: { password: "" }, notes: "" };
    const { login, notes } = await v1.decryptRecord(await v1.encryptRecord(record));
    expect({ login, notes }).toEqual({ login: { password: "" }, notes: "" });
  });
});

describe("a record with sections that do not match its type", () => {
  const login = { username: "u" };
  const card = { number: "4111" };
  const identity = { firstName: "A" };
  const base = { name: "Mixed", favorite: false, reprompt: 0 };
  const loginWithCard: VaultRecord = { ...base, type: RecordType.Login, login, card };
  const noteWithMore: VaultRecord = {
    ...base,
    type: RecordType.SecureNote,
    secureNote: { type: 0 },
    login,
    identity,
  };
  const { login: _, ...withoutLogin } = loginWithCard;

  it("keeps them all in a v1 account", async () => {
    for (const record of [loginWithCard, noteWithMore, withoutLogin]) {
      const { key, ...decrypted } = await v1.decryptRecord(await v1.encryptRecord(record));
      expect(decrypted).toEqual(record);
    }
  });

  it.each([
    ["card", loginWithCard],
    ["login, identity", noteWithMore],
    ["login", withoutLogin],
    ["sshKey", { ...base, type: RecordType.SshKey }],
  ] as [string, VaultRecord][])("is refused in a v2 account: %s", async (sections, record) => {
    const error = await v2.encryptRecord(record).catch((error) => error);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain(`: ${sections}`);
  });
});

/** Paths of the strings of a v1 record that are encrypted, its key included. */
function encryptedValues(value: unknown, path: string[] = []): string[][] {
  if (typeof value === "string") return /^2\..+\|.+\|.+$/.test(value) ? [path] : [];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([field, inner]) =>
    encryptedValues(inner, [...path, field]),
  );
}

it("moves what it does not read to the new key of a v1 record that had none", async () => {
  const { account, records } = vector("v1-pbkdf2-password");
  const opened = await crypto.openAccount(account);
  const old = records.filter(({ encrypted }) => !encrypted.key && encrypted.attachments);
  expect(old).toHaveLength(2);
  for (const { encrypted, decrypted } of old) {
    const received = { ...encrypted, newField: { secret: encrypted.name } };
    const saved = await opened.encryptRecord(await opened.decryptRecord(received));
    expect(saved.key).toBeTruthy();

    // Read through the notes, as a client that knows the field would: with the key of the record.
    const read = async (value: unknown) =>
      (await opened.decryptRecord({ ...saved, notes: value })).notes;
    expect(await read((saved.newField as { secret: string }).secret)).toBe(decrypted.name);
    const [attachment] = saved.attachments as [{ fileName: string }];
    expect(await read(attachment.fileName)).toBe("secret.txt");
  }
});

it("keeps the key of a v1 record that has one, so what it does not read stays readable", async () => {
  const encrypted = await v1.encryptRecord(fullLogin);
  const received = { ...encrypted, newField: { secret: encrypted.name } };
  const saved = await v1.encryptRecord(await v1.decryptRecord(received));
  const { secret } = saved.newField as { secret: string };
  expect((await v1.decryptRecord({ ...saved, notes: secret })).notes).toBe(fullLogin.name);
});

it("finds a record by its key, which stays the same however it is wrapped", async () => {
  for (const account of [v1, v2]) {
    const sent = await account.encryptRecord(fullLogin);
    const other = await account.encryptRecord(fullLogin);
    const edited = await account.encryptRecord({ ...fullLogin, key: String(sent.key) });
    expect(edited.key).not.toBe(sent.key);
    const unreadable = { type: 1, key: "2.not a key" };
    const without = { type: 1, key: null };

    const find = (records: EncryptedRecord[], key: unknown) =>
      account.findByKey(records, [String(key)]);
    expect(await find([unreadable, without, other, edited], sent.key)).toBe(edited);
    expect(await find([unreadable, without, other], sent.key)).toBeUndefined();
    expect(await find([edited], unreadable.key)).toBeUndefined();
  }
});

it("gives a copy a key of its own, and moves what it does not read to it", async () => {
  const encrypted = await v1.encryptRecord(fullLogin);
  const received = { ...encrypted, newField: { secret: encrypted.name } };
  const record = await v1.decryptRecord(received);

  const copy = await v1.encryptRecord(record, { hasNewKey: true });

  const read = async (key: unknown, notes: unknown) =>
    (await v1.decryptRecord({ ...copy, key, notes })).notes;
  const { secret } = copy.newField as { secret: string };
  expect(await read(copy.key, secret)).toBe(fullLogin.name);
  await expect(v1.decryptRecord({ ...copy, key: encrypted.key })).rejects.toThrow();
  const { newField, ...known } = copy;
  const { key: _, ...copied } = await v1.decryptRecord(known as EncryptedRecord);
  const { key: __, ...before } = await v1.decryptRecord(encrypted);
  expect(copied).toEqual(before);
});
