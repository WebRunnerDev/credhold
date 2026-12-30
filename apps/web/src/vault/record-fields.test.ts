import { RecordType, type VaultRecord } from "@credhold/crypto";
import { describe, expect, it } from "vitest";
import { dictionaries } from "../i18n/dictionaries";
import { fieldsOf } from "./record-fields";

const text = dictionaries.en.records;
const passkey = {
  ...{ credentialId: "a5b1c2d3-0000-4000-8000-000000000000", keyType: "public-key" },
  ...{ keyAlgorithm: "ECDSA", keyCurve: "P-256", keyValue: "key", rpId: "a.example" },
  ...{ userName: "alice", counter: "0", discoverable: "true" },
  creationDate: "2026-12-21T18:42:00Z",
};
const base = { name: "Record", favorite: false, reprompt: 0 };

/** The fields as the user reads them. A star stands for a value that is hidden at first. */
const shown = (record: Partial<VaultRecord> & Pick<VaultRecord, "type">) =>
  fieldsOf({ ...base, ...record }, text).map(
    ({ label, value, isSecret }) => `${label}: ${isSecret ? "*" : ""}${value}`,
  );

describe("the fields of a record", () => {
  it("are all those of a login, with everything that opens an account hidden", () => {
    const login: Partial<VaultRecord> & Pick<VaultRecord, "type"> = {
      type: RecordType.Login,
      login: {
        username: "alice",
        password: "hunter2",
        uris: [{ uri: "https://a.example" }, {}, { uri: "https://b.example" }],
        totp: "JBSWY3DP",
      },
      notes: "First line\nSecond line",
      fields: [
        { type: 0, name: "Account ID", value: "9f2c" },
        { type: 1, name: "Answer", value: "blue" },
        { type: 2, name: "Shared", value: "true" },
        { type: 2, name: "Old", value: "false" },
        { type: 3, name: "Login box", linkedId: 100 },
        { type: 0, value: "no name" },
      ],
      passwordHistory: [{ password: "hunter1", lastUsedDate: "2026-12-21T18:42:00Z" }],
    };

    expect(shown(login)).toEqual([
      "Username: alice",
      "Password: *hunter2",
      "Address: https://a.example",
      "Address: https://b.example",
      "Authenticator key: *JBSWY3DP",
      "Account ID: 9f2c",
      "Answer: *blue",
      "Shared: Yes",
      "Old: No",
      "Login box: Same as “Username”",
      "Field without a name: no name",
      "Note: First line\nSecond line",
      "Earlier password: *hunter1",
    ]);
  });

  it("give no copy of what only the interface says: a linked field, a yes or no, a passkey", () => {
    const fields = fieldsOf(
      {
        ...{ ...base, type: RecordType.Login },
        login: { username: "alice", fido2Credentials: [passkey] },
        fields: [
          { type: 0, name: "Account ID", value: "9f2c" },
          { type: 2, name: "Shared", value: "true" },
          { type: 2, name: "Never set" },
          { type: 3, name: "Login box", linkedId: 100 },
          { type: 3, name: "Unknown link", linkedId: 999 },
        ],
      },
      text,
    );

    expect(fields.map(({ label }) => label)).toEqual([
      ...["Username", "Passkey", "Account ID", "Shared", "Never set", "Login box", "Unknown link"],
    ]);
    expect(fields.filter(({ hasNoCopy }) => !hasNoCopy).map(({ value }) => value)).toEqual([
      ...["alice", "9f2c"],
    ]);
  });

  it("keep the user's own fields that have a name and no value, with nothing to hide or copy", () => {
    const fields = fieldsOf(
      {
        ...{ ...base, type: RecordType.Login, login: { username: "" } },
        fields: [
          { type: 0, name: "Later", value: "" },
          { type: 0, name: "Never set" },
          { type: 1, name: "Hidden", value: "" },
          { type: 0, value: "" },
        ],
      },
      text,
    );

    expect(fields).toEqual(
      ["Later", "Never set", "Hidden"].map((label, index) => ({
        ...{ id: `custom-${index}`, label, value: "" },
        ...{ isSecret: false, hasNoCopy: true },
      })),
    );
  });

  it("name one main secret of a login, its password", () => {
    const login = { username: "alice", password: "hunter2", totp: "JBSWY3DP" };
    const fields = fieldsOf({ ...base, type: RecordType.Login, login }, text);

    expect(fields.filter(({ isMain }) => isMain).map(({ value }) => value)).toEqual(["hunter2"]);
  });

  it("have an id each, so that one is never copied or shown in place of another", () => {
    const uris = [{ uri: "https://a.example" }, { uri: "https://a.example" }];
    const fields = fieldsOf(
      {
        ...{ ...base, type: RecordType.Login, login: { username: "a", uris } },
        fields: [
          { type: 0, name: "PIN", value: "1" },
          { type: 0, name: "PIN", value: "2" },
        ],
      },
      text,
    );

    expect(new Set(fields.map(({ id }) => id)).size).toBe(fields.length);
  });

  it("are the text of a note", () => {
    expect(shown({ type: RecordType.SecureNote, secureNote: { type: 0 }, notes: "1180" })).toEqual([
      "Text: 1180",
    ]);
  });

  it.each<[string, Partial<VaultRecord> & Pick<VaultRecord, "type">, string[]]>([
    [
      "a card",
      {
        type: RecordType.Card,
        card: {
          cardholderName: "A",
          brand: "Visa",
          number: "4111",
          expMonth: "8",
          expYear: "2029",
        },
      },
      ["Cardholder: A", "Brand: Visa", "Number: *4111", "Expires: 08/2029"],
    ],
    [
      "an SSH key",
      {
        type: RecordType.SshKey,
        sshKey: { privateKey: "secret", publicKey: "open", keyFingerprint: "print" },
      },
      ["Public key: open", "Fingerprint: print", "Private key: *secret"],
    ],
    [
      "a bank account",
      { type: RecordType.BankAccount, bankAccount: { bankName: "Bank", pin: "1", iban: "KZ1" } },
      ["Bank: Bank", "PIN: *1", "IBAN: *KZ1"],
    ],
    [
      "a driver's license",
      {
        type: RecordType.DriversLicense,
        driversLicense: { firstName: "Alice", licenseNumber: "7", expirationDate: "2030-01-02" },
      },
      ["First name: Alice", "License number: *7", "Expires: 2030-01-02"],
    ],
    [
      "a passport",
      { type: RecordType.Passport, passport: { surname: "Doe", passportNumber: "N1" } },
      ["Surname: Doe", "Passport number: *N1"],
    ],
    [
      "an identity",
      {
        type: RecordType.Identity,
        identity: { firstName: "Alice", email: "a@example.com", passportNumber: "N1" },
      },
      ["First name: Alice", "Email: a@example.com", "Passport number: *N1"],
    ],
  ])("are those of %s that are filled in", (_, record, expected) => {
    expect(shown(record)).toEqual(expected);
  });
});
