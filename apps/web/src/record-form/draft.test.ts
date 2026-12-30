import { RecordType, type VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { applyDraft, draftOf, type FormValues, faultsOf, isChanged, newDraft } from "./draft";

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
  return applyDraft({ ...draft, values: { ...draft.values, ...change(draft.values) } }, record);
}

describe("an edited record", () => {
  it("is the same as before if nothing was changed", () => {
    expect(applyDraft(draftOf(login), login)).toEqual(login);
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
        { key: 92, name: "Token", value: "abc", isHidden: true },
        { key: 93, name: "", value: "", isHidden: false },
      ],
    }));

    expect(edited.login?.uris).toEqual([{ match: 5 }, { uri: "https://new.example" }]);
    expect(edited.fields?.map(({ name, type }) => [name, type])).toEqual([
      ...[
        ["Admin", 2],
        ["PIN", 1],
        ["Same", 3],
        ["Token", 1],
      ],
    ]);
  });

  it("is only a login or a note", () => {
    const others = Object.values(RecordType).filter((type) => type > 2);
    expect(others).toHaveLength(6);
    for (const type of others) expect(() => draftOf({ ...login, type })).toThrow("not edited here");
  });

  it("keeps the folder it was moved to meanwhile, unless the form has another", () => {
    const moved = { ...login, folderId: "home", favorite: false };
    expect(applyDraft(draftOf(login), moved)).toMatchObject({ folderId: "home", favorite: false });
    const draft = draftOf(login);
    draft.values = { ...draft.values, folderId: "" };
    expect(applyDraft(draft, moved).folderId).toBeUndefined();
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
    const shown = ({ fields }: FormValues) => fields.map((row) => ({ ...row, isHidden: false }));
    expect(changed((all) => ({ fields: shown(all) }))).toBe(true);
  });

  it("wants a name, and an address that can be one, but leaves the old ones alone", () => {
    const faults = (record: VaultRecord, change: Partial<FormValues>) => {
      const draft = draftOf(record);
      return faultsOf({ ...draft, values: { ...draft.values, ...change } });
    };
    const odd = { ...login, login: { uris: [{ uri: "localhost" }, { uri: "a b", match: 4 }] } };

    expect(faults(login, { name: "  " })).toEqual({ name: true, addresses: [] });
    expect(faults(odd, {})).toEqual({ name: false, addresses: [] });
    const uris = [
      "localhost",
      "https://a b",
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
