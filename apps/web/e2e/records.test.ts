import { loadCrypto, RecordType, type VaultRecord } from "@credhold/crypto";
import { expect, it } from "vitest";
import { dictionaries } from "../src/i18n/dictionaries";
import { fieldsOf } from "../src/vault/record-fields";
import { listRecords, searchRecords } from "../src/vault/records";
import { MemoryStore, newClient, startServer } from "./server";

const server = startServer();
const masterPassword = "correct horse battery staple";
const text = dictionaries.en.records;

const common = { favorite: false, reprompt: 0 };
const records: VaultRecord[] = [
  {
    ...common,
    ...{ type: RecordType.Login, name: "Work mail" },
    login: {
      ...{ username: "alice", password: "hunter2" },
      uris: [{ uri: "https://mail.example.com" }],
    },
  },
  {
    ...common,
    ...{ type: RecordType.SecureNote, name: "Door codes", notes: "Gate: 1180\nHouse: 4409" },
    secureNote: { type: 0 },
  },
  {
    ...common,
    ...{ type: RecordType.Card, name: "Bank card" },
    card: { cardholderName: "A ALICE", number: "4111111111111111", code: "123" },
  },
  {
    ...common,
    ...{ type: RecordType.Identity, name: "My identity" },
    identity: { firstName: "Alice", lastName: "Doe", ssn: "000-00-0000" },
  },
  {
    ...common,
    ...{ type: RecordType.SshKey, name: "Deploy key" },
    sshKey: { privateKey: "PRIVATE", publicKey: "ssh-ed25519 AAAA", keyFingerprint: "SHA256:x" },
  },
];

/** Calls the server by the protocol, as an official client would. */
async function call(path: string, sessionToken: string, body?: object) {
  const response = await fetch(`${server.url()}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: body && JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response.json();
}

it("shows, finds and opens what another client has saved by the protocol", async () => {
  const email = `alice-${crypto.randomUUID()}@example.com`;
  await server.allow(email);
  const store = new MemoryStore();
  const client = newClient(server.url(), { store });
  await client.register({ email, masterPassword });
  await client.signIn({ email, masterPassword });
  const sessionToken = store.saved?.sessionToken ?? "";
  // biome-ignore lint/suspicious/noExplicitAny: the shape is that of the protocol.
  const { profile, userDecryption } = (await call("/api/sync", sessionToken)) as any;
  const otherClient = await (await loadCrypto()).openAccount({
    ...{ userId: profile.id, accountKeys: profile.accountKeys, masterPassword },
    masterPasswordUnlock: userDecryption.masterPasswordUnlock,
  });
  for (const record of records) {
    const encrypted = await otherClient.encryptRecord(record);
    // Every name has a space, which base64 has not: a shorter one may turn up there by chance.
    expect(JSON.stringify(encrypted)).not.toContain(record.name);
    await call("/api/ciphers", sessionToken, encrypted);
  }

  const listed = listRecords((await client.sync()).records, "en");

  expect(listed.map(({ name }) => name)).toEqual([
    "Bank card",
    "Deploy key",
    "Door codes",
    "My identity",
    "Work mail",
  ]);
  expect(searchRecords(listed, "mail.example")).toMatchObject([records[0]]);
  const shown = Object.fromEntries(
    listed.map((record) => [record.name, fieldsOf(record, text).map(({ value }) => value)]),
  );
  expect(shown).toEqual({
    "Work mail": ["alice", "hunter2", "https://mail.example.com"],
    "Door codes": ["Gate: 1180\nHouse: 4409"],
    "Bank card": ["A ALICE", "4111111111111111", "123"],
    "My identity": ["Alice", "Doe", "000-00-0000"],
    "Deploy key": ["ssh-ed25519 AAAA", "SHA256:x", "PRIVATE"],
  });
});
