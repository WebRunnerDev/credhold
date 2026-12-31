import { afterEach, describe, expect, it, vi } from "vitest";
import { vector, vectors } from "../test/vectors";
import {
  KdfType,
  loadCrypto,
  type OpenAccount,
  UnreadableDataError,
  WrongMasterPasswordError,
} from "./index";

const crypto = await loadCrypto();
const ARGON2ID = { kdfType: KdfType.Argon2id, iterations: 6, memory: 32, parallelism: 4 };
const PBKDF2 = { kdfType: KdfType.Pbkdf2, iterations: 600_000 };
const userId = "bc010600-0000-4000-8000-00000000abcd";

afterEach(() => vi.unstubAllGlobals());

// @ts-expect-error Only the type of an account is public, not its class, whose statics take SDK types.
type _NoClass = typeof OpenAccount;

it.each(vectors)("opens $name with its master password", async ({ account, records }) => {
  const opened = await crypto.openAccount(account);
  for (const { encrypted, decrypted } of records) {
    expect((await opened.decryptRecord(encrypted)).name).toBe(decrypted.name);
  }
});

it.each(vectors)("tells a wrong master password for $name apart", async ({ account }) => {
  const opening = crypto.openAccount({ ...account, masterPassword: "not the password" });
  await expect(opening).rejects.toBeInstanceOf(WrongMasterPasswordError);
});

it("does not blame the password for keys of another account", async () => {
  const { account } = vector("v2-argon2id-blob");
  const { accountKeys } = vector("v2-pbkdf2-blob").account;
  await expect(crypto.openAccount({ ...account, accountKeys })).rejects.toBeInstanceOf(
    UnreadableDataError,
  );
});

it("refuses a v2 account whose signature keys the server left out", async () => {
  const { account } = vector("v2-argon2id-blob");
  const { publicKeyEncryptionKeyPair } = account.accountKeys;
  for (const accountKeys of [
    { publicKeyEncryptionKeyPair },
    { publicKeyEncryptionKeyPair: { ...publicKeyEncryptionKeyPair, signedPublicKey: null } },
  ]) {
    await expect(crypto.openAccount({ ...account, accountKeys })).rejects.toBeInstanceOf(
      UnreadableDataError,
    );
  }
});

it.each(vectors.filter((candidate) => candidate.masterPasswordHash))(
  "computes the password hash the server knows for $name",
  async (candidate) => {
    const { masterPassword, masterPasswordUnlock } = candidate.account;
    await expect(
      crypto.hashMasterPassword({ masterPassword, ...masterPasswordUnlock }),
    ).resolves.toBe(candidate.masterPasswordHash);
  },
);

it("creates a v2 account that opens with Argon2id, without a request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const masterPassword = "correct horse battery staple";
  const registration = await crypto.createAccount({ email: " New@Example.com ", masterPassword });

  expect(fetch).not.toHaveBeenCalled();
  expect(registration.email).toBe("new@example.com");
  const { masterPasswordAuthentication, masterPasswordUnlock, accountKeys } = registration;
  expect(masterPasswordUnlock).toMatchObject({ kdf: ARGON2ID, salt: "new@example.com" });
  expect(masterPasswordAuthentication).toEqual({
    kdf: ARGON2ID,
    salt: "new@example.com",
    masterPasswordAuthenticationHash: await crypto.hashMasterPassword({
      masterPassword,
      kdf: ARGON2ID,
      salt: "new@example.com",
    }),
  });
  expect(accountKeys).toMatchObject({
    publicKeyEncryptionKeyPair: { publicKey: expect.any(String) },
    signatureKeyPair: { signatureAlgorithm: "mldsa44", verifyingKey: expect.any(String) },
    securityState: { securityVersion: 2 },
  });

  // What the server would hand back at sign-in is what it was sent, stored as JSON.
  const stored = JSON.parse(JSON.stringify({ masterPasswordUnlock, accountKeys }));
  const account = await crypto.openAccount({ userId, masterPassword, ...stored });
  const encrypted = await account.encryptFolder({ name: "Work" });
  expect((await account.decryptFolder(encrypted)).name).toBe("Work");
});

it("creates several accounts at once without mixing them up", async () => {
  const emails = ["a@example.com", "b@example.com"];
  const registrations = await Promise.all(
    emails.map((email) => crypto.createAccount({ email, masterPassword: `password of ${email}` })),
  );
  expect(registrations.map(({ email }) => email)).toEqual(emails);
  for (const [index, email] of emails.entries()) {
    const registration = registrations[index];
    if (!registration) throw new Error("Missing registration");
    await crypto.openAccount({ userId, masterPassword: `password of ${email}`, ...registration });
  }
});

it("prepares a KDF change that keeps the vault readable", async () => {
  const { account, masterPasswordHash, records } = vector("v2-pbkdf2-blob");
  const { masterPassword, masterPasswordUnlock: current } = account;
  const opened = await crypto.openAccount(account);
  const change = await opened.changeKdf({ masterPassword, current, kdf: ARGON2ID });

  expect(change.masterPasswordHash).toBe(masterPasswordHash);
  expect(change.authenticationData.masterPasswordAuthenticationHash).toBe(
    await crypto.hashMasterPassword({ masterPassword, kdf: ARGON2ID, salt: current.salt }),
  );
  expect(change.unlockData.kdf).toEqual(ARGON2ID);
  const reopened = await crypto.openAccount({
    ...account,
    masterPasswordUnlock: change.unlockData,
  });
  for (const { encrypted, decrypted } of records) {
    expect((await reopened.decryptRecord(encrypted)).name).toBe(decrypted.name);
  }

  // And back, from the settings the server has by now.
  const back = await reopened.changeKdf({
    masterPassword,
    current: change.unlockData,
    kdf: PBKDF2,
  });
  expect(back.authenticationData.masterPasswordAuthenticationHash).toBe(masterPasswordHash);
});

it("does nothing with an account after it is locked", async () => {
  const { account, records } = vector("v2-argon2id-blob");
  const opened = await crypto.openAccount(account);
  await opened.changeKdf({
    masterPassword: account.masterPassword,
    current: account.masterPasswordUnlock,
    kdf: PBKDF2,
  });
  await opened.lock();
  await opened.lock();
  const [record] = records;
  if (!record) throw new Error("No record in the vector");
  await expect(async () => opened.decryptRecord(record.encrypted)).rejects.toThrow("locked");
  await expect(async () => opened.encryptFolder({ name: "Work" })).rejects.toThrow("locked");
});

it("reads and writes folders, keeps their unknown fields and reports a damaged name", async () => {
  for (const { account, folders } of vectors) {
    const opened = await crypto.openAccount(account);
    for (const { encrypted, decrypted } of folders) {
      const folder = await opened.decryptFolder({ ...encrypted, color: "blue" });
      expect(folder).toEqual({ ...decrypted, otherFields: { color: "blue" } });
      const saved = await opened.encryptFolder({ ...folder, name: "Renamed" });
      expect(saved).toMatchObject({ id: encrypted.id, color: "blue" });
      expect(await opened.decryptFolder(saved)).toEqual({ ...folder, name: "Renamed" });
      const damaged = { ...encrypted, name: `${encrypted.name.slice(0, -8)}AAAAAAA=` };
      await expect(opened.decryptFolder(damaged)).rejects.toBeInstanceOf(UnreadableDataError);
    }
  }
});

describe("a text sealed for the time of a lock", () => {
  const text = JSON.stringify({ password: "hunter2", note: "a|\u{1f511}\n".repeat(20_000) });

  it("is encrypted at once, and opens after the account is opened again", async () => {
    for (const { account } of vectors) {
      const before = await crypto.openAccount(account);
      const sealed = before.sealText(text);
      await before.lock();

      expect(typeof sealed).toBe("string");
      expect(sealed).not.toContain("hunter2");
      expect(() => before.openText(sealed)).toThrow("locked");
      const after = await crypto.openAccount(account);
      expect(after.openText(sealed)).toBe(text);
    }
  });

  it("does not open with the keys of another account, or damaged", async () => {
    const own = await crypto.openAccount(vector("v2-argon2id-blob").account);
    const other = await crypto.openAccount(vector("v1-argon2id-password").account);
    const sealed = own.sealText(text);

    expect(() => other.openText(sealed)).toThrow(UnreadableDataError);
    expect(() => own.openText(`${sealed.slice(0, -8)}AAAAAAA=`)).toThrow(UnreadableDataError);
  });
});
