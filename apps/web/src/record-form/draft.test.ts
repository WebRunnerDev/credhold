import { RecordType, type VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import {
  applyDraft,
  asNew,
  draftOf,
  type FormValues,
  faultsOf,
  isChanged,
  isInRecord,
  isProtected,
  leftOutOf,
  newDraft,
} from "./draft";

const passkey = {
  ...{ credentialId: "a5b1c2d3-0000-4000-8000-000000000000", keyType: "public-key" },
  ...{ keyAlgorithm: "ECDSA", keyCurve: "P-256", keyValue: "key", rpId: "a.example" },
  ...{ counter: "0", discoverable: "true", creationDate: "2026-12-21T18:42:00.000Z" },
};
const login: VaultRecord = {
  ...{ id: "1", type: RecordType.Login, name: " Mail ", favorite: true, reprompt: 1 },
  ...{ key: "wrapped", folderId: "work", revisionDate: "2026-12-21T18:42:00.000Z" },
  notes: "",
  login: {
    ...{ username: "alice", password: "hunter2", totp: "JBSWY3DP", autofillOnPageLoad: false },
    fido2Credentials: [passkey],
    uris: [
      { uri: "https://a.example", match: 3, otherFields: { newer: 1 } },
      { match: 5 },
      { uri: "https://b.example", match: 1 },
    ],
    otherFields: { newer: "login" },
  },
  fields: [
    { type: 0, name: "City", value: "Almaty" },
    { type: 2, name: "Admin", value: "true" },
    { type: 1, name: "PIN", value: "1111", otherFields: { newer: true } },
    { type: 3, name: "Same", linkedId: 100 },
  ],
  passwordHistory: [{ password: "old", lastUsedDate: "2025-01-01T00:00:00.000Z" }],
  otherFields: { newer: [1] },
};

/** The record after these values were entered in its form. */
function edit(record: VaultRecord, change: (values: FormValues) => Partial<FormValues>) {
  const draft = draftOf(record);
  return applyDraft({ ...draft, values: { ...draft.values, ...change(draft.values) } });
}

describe("an edited record", () => {
  it("is the same as before if nothing was changed", () => {
    expect(applyDraft(draftOf(login))).toEqual(login);
  });

  it("keeps all that the form does not show", () => {
    const edited = edit(login, ({ addresses, fields }) => ({
      ...{ name: "Post ", username: "", password: "new", note: "a\nb", folderId: "" },
      addresses: addresses.map((row, index) =>
        index ? row : { ...row, uri: " https://c.example" },
      ),
      fields: fields.map((row) => (row.name === "PIN" ? { ...row, value: "2222" } : row)),
    }));

    expect(edited).toEqual({
      ...login,
      ...{ name: "Post", notes: "a\nb", folderId: undefined },
      login: {
        ...login.login,
        ...{ username: undefined, password: "new" },
        uris: [
          { uri: "https://c.example", match: 3, otherFields: { newer: 1 } },
          { match: 5 },
          { uri: "https://b.example", match: 1 },
        ],
      },
      fields: [
        { type: 0, name: "City", value: "Almaty" },
        { type: 2, name: "Admin", value: "true" },
        { type: 1, name: "PIN", value: "2222", otherFields: { newer: true } },
        { type: 3, name: "Same", linkedId: 100 },
      ],
    });
  });

  it("loses the addresses and fields that were removed or emptied, and gets the new ones last", () => {
    const edited = edit(login, ({ addresses, fields }) => ({
      addresses: [
        ...addresses.slice(1).map((row) => (row.uri ? { ...row, uri: "  " } : row)),
        { key: 90, uri: "https://new.example" },
        { key: 91, uri: "" },
      ],
      fields: [
        ...fields.filter(({ name }) => name !== "City"),
        { key: 92, name: "Token", value: "abc", type: 1 },
        { key: 93, name: "", value: "", type: 0 },
        { key: 94, name: "Remember", value: "true", type: 2 },
        { key: 95, name: "Email", value: "", type: 3, linkedId: 100 },
      ],
    }));

    expect(edited.login?.uris).toEqual([{ match: 5 }, { uri: "https://new.example" }]);
    expect(edited.fields?.map(({ name, type }) => [name, type])).toEqual([
      ...[
        ["Admin", 2],
        ["PIN", 1],
        ["Same", 3],
        ["Token", 1],
        ["Remember", 2],
        ["Email", 3],
      ],
    ]);
  });

  it("changes yes/no and linked fields, and keeps the rest of them and the order", () => {
    const record: VaultRecord = {
      ...login,
      fields: [
        { type: 3, name: "Same", linkedId: 100, otherFields: { newer: 1 } },
        { type: 9, name: "Newer kind", value: "x" },
        { type: 2, name: "Admin", value: "true", otherFields: { newer: 2 } },
        { type: 3, name: "Card", linkedId: 305 },
        { type: 2, name: "Unset" },
        { type: 0, name: "City", value: "Almaty" },
      ],
    };
    const { fields } = draftOf(record).values;
    expect(fields.map(({ name }) => name)).toEqual(["Same", "Admin", "Unset", "City"]);

    const edited = edit(record, () => ({
      fields: fields.map((row) => {
        if (row.name === "Same") return { ...row, linkedId: 101 };
        return row.name === "Admin" ? { ...row, name: "Root", value: "false" } : row;
      }),
    }));

    expect(edited.fields).toEqual([
      { type: 3, name: "Same", linkedId: 101, otherFields: { newer: 1 } },
      { type: 9, name: "Newer kind", value: "x" },
      { type: 2, name: "Root", value: "false", otherFields: { newer: 2 } },
      { type: 3, name: "Card", linkedId: 305 },
      { type: 2, name: "Unset" },
      { type: 0, name: "City", value: "Almaty" },
    ]);
  });

  it("keeps a linked field of a note without showing it: a note has nothing to repeat", () => {
    const note: VaultRecord = {
      ...{ type: 2, name: "Note", favorite: false, reprompt: 0, secureNote: { type: 0 } },
      fields: [{ type: 3, name: "Same", linkedId: 100 }],
    };
    expect(draftOf(note).values.fields).toEqual([]);
    expect(edit(note, () => ({ note: "x" })).fields).toEqual(note.fields);
  });

  it("is only a login or a note", () => {
    const others = Object.values(RecordType).filter((type) => type > 2);
    expect(others).toHaveLength(6);
    for (const type of others) expect(() => draftOf({ ...login, type })).toThrow("not edited here");
  });
});

describe("a new record", () => {
  const values = (type: 1 | 2) => ({ ...newDraft(type).values, name: "New", note: "text" });

  it("has the section of its type and only what was filled in", () => {
    expect(applyDraft({ ...newDraft(1), values: { ...values(1), username: "me" } })).toEqual({
      ...{ type: 1, name: "New", notes: "text", favorite: false, reprompt: 0 },
      login: { username: "me" },
    });
    expect(applyDraft({ ...newDraft(2), values: values(2) })).toEqual({
      ...{ type: 2, name: "New", notes: "text", favorite: false, reprompt: 0 },
      secureNote: { type: 0 },
    });
  });
});

describe("the master password", () => {
  it("is asked for if the record wants it, also for a new one in its place", () => {
    const { reprompt } = login;
    expect(reprompt).toBe(1);
    const open = { ...login, reprompt: 0 };

    expect(isProtected(draftOf(login), undefined)).toBe(true);
    expect(isProtected(draftOf(open), login)).toBe(true);
    expect(isProtected(asNew(draftOf(login)), undefined)).toBe(true);
    expect(isProtected(asNew(draftOf(open)), undefined)).toBe(false);
    expect(isProtected(newDraft(1), undefined)).toBe(false);
  });
});

describe("a new record in place of one that is gone", () => {
  const edited = () => {
    const draft = draftOf({ ...login, deletedDate: "2026-12-22T00:00:00.000Z" });
    return { ...draft, values: { ...draft.values, password: "new" } };
  };

  it("has what the form shows and what it does not, but no identity, passkey or history", () => {
    const record = applyDraft(asNew(edited()));

    const { id, revisionDate, passwordHistory, ...rest } = login;
    const { fido2Credentials, ...section } = login.login ?? {};
    // The key goes along, to read what is encrypted with it. The new record gets another.
    expect(record).toEqual({ ...rest, login: { ...section, password: "new" } });
    expect(leftOutOf(edited())).toEqual(["passkey", "earlierPasswords"]);
    const plain = draftOf({ ...login, passwordHistory: undefined, login: { password: "1" } });
    expect(leftOutOf(plain)).toEqual([]);
    // The one that the edit replaces is an earlier password too.
    const replaced = { ...plain, values: { ...plain.values, password: "2" } };
    expect(leftOutOf(replaced)).toEqual(["earlierPasswords"]);
  });

  it("is something to lose, also if nothing was changed, and comes from another form", () => {
    const draft = draftOf(login);
    const copy = asNew(draft);

    expect(isChanged(draft)).toBe(false);
    expect(isChanged(copy)).toBe(true);
    expect(copy.form).not.toBe(draft.form);
    expect(applyDraft(asNew(copy))).toEqual(applyDraft(copy));
  });
});

describe("the form", () => {
  const changed = (change: (values: FormValues) => Partial<FormValues>) => {
    const draft = draftOf(login);
    return isChanged({ ...draft, values: { ...draft.values, ...change(draft.values) } });
  };

  it("has something to lose only when what would be saved is different", () => {
    expect(isChanged(newDraft(1))).toBe(false);
    expect(changed(() => ({}))).toBe(false);
    expect(changed(({ addresses }) => ({ addresses: [...addresses, { key: 90, uri: "" }] }))).toBe(
      false,
    );
    expect(changed(() => ({ note: "x" }))).toBe(true);
    expect(changed(({ fields }) => ({ fields: fields.slice(1) }))).toBe(true);
    const field = (row: object) => ({ key: 90, name: "", value: "", ...row });
    const adds = (row: object) =>
      changed(({ fields }) => ({ fields: [...fields, field(row)] as FormValues["fields"] }));
    expect(adds({ type: 1 })).toBe(false);
    expect(adds({ type: 2, value: "false" })).toBe(true);
    expect(adds({ type: 3, linkedId: 100 })).toBe(true);
    const relinked = ({ fields }: FormValues) =>
      fields.map((row) => (row.type === 3 ? { ...row, linkedId: 101 } : row));
    expect(changed((all) => ({ fields: relinked(all) }))).toBe(true);
  });

  it("finds yes/no and linked fields in a record that has them", () => {
    const draft = draftOf(login);
    const having = (fields: VaultRecord["fields"]) => isInRecord(draft, { ...login, fields });
    const [city, admin, pin, same] = login.fields ?? [];
    if (!city || !admin || !pin || !same) throw new Error("The record has four fields");

    expect(having(login.fields)).toBe(true);
    expect(having([city, { ...admin, value: "false" }, pin, same])).toBe(false);
    expect(having([city, admin, pin, { ...same, linkedId: 101 }])).toBe(false);
  });

  it("wants a name for a yes/no or a linked field, but leaves the old ones alone", () => {
    const unnamed = { ...login, fields: [{ type: 2, value: "true" }] };
    const draft = draftOf(unnamed);
    const added = [
      { key: 7, name: " ", value: "false", type: 2 as const },
      { key: 8, name: "", value: "", type: 3 as const, linkedId: 100 },
      { key: 9, name: "", value: "x", type: 0 as const },
    ];
    const fields = [...draft.values.fields, ...added];

    expect(faultsOf({ ...draft, values: { ...draft.values, fields } }).fields).toEqual([7, 8]);
  });

  it("wants a name, and no spaces in an address, but leaves the old ones alone", () => {
    const faults = (record: VaultRecord, change: Partial<FormValues>) => {
      const draft = draftOf(record);
      return faultsOf({ ...draft, values: { ...draft.values, ...change } });
    };
    const odd = { ...login, login: { uris: [{ uri: "my router" }, { uri: "a b", match: 4 }] } };

    expect(faults(login, { name: "  " })).toEqual({ name: true, addresses: [], fields: [] });
    expect(faults(odd, {})).toEqual({ name: false, addresses: [], fields: [] });
    const uris = [
      "my router",
      "https://a b",
      "localhost",
      "nas/admin",
      " https://a.example ",
      "androidapp://a",
      "a.example",
      "",
    ];
    const addresses = uris.map((uri, key) => ({ key, uri }));
    expect(faults(login, { addresses }).addresses).toEqual([0, 1]);
    const pattern = draftOf(odd).values.addresses.map((row) => ({ ...row, uri: `${row.uri} c` }));
    expect(faults(odd, { addresses: pattern }).addresses).toEqual([0]);
  });
});
