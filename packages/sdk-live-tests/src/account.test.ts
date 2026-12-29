import { join } from "node:path";
import { loadCrypto } from "@credhold/crypto";
import { expect, it } from "vitest";
import { importRequest, leftOut, registrationFor } from "./account";
import { parseServerAddress } from "./address";
import { readVectors } from "./vectors";

const crypto = await loadCrypto();
const vectors = readVectors(join(import.meta.dirname, "../../crypto/test-vectors"));
const email = "somebody-else@example.com";

it.each(vectors)("registers $name under another email", async ({ account, vault }) => {
  if (!account) throw new Error("No master password");
  const { masterPassword, userId } = account;
  const registration = await registrationFor(crypto, account, email);
  const { masterPasswordAuthentication, masterPasswordUnlock, accountKeys } = registration;

  const { kdf } = account.masterPasswordUnlock;
  expect(masterPasswordUnlock).toMatchObject({ kdf, salt: email });
  expect(masterPasswordAuthentication).toEqual({
    kdf: masterPasswordUnlock.kdf,
    salt: email,
    masterPasswordAuthenticationHash: await crypto.hashMasterPassword({
      masterPassword,
      kdf,
      salt: email,
    }),
  });
  const opened = await crypto.openAccount({
    userId,
    masterPassword,
    masterPasswordUnlock,
    accountKeys,
  });
  for (const { encrypted } of vault.folders) {
    expect((await opened.decryptFolder(encrypted as never)).name).toMatch(/ Folder$/);
  }
});

it("tells what an import cannot carry", () => {
  const vector = vectors.find(({ name }) => name === "v1-pbkdf2-password");
  expect(vector && leftOut(vector.vault)).toBe("3 attachment(s), 1 Send(s)");
});

it("puts imported records into their folders by position", () => {
  const record = (id: string, folderId: string | null) => ({
    id,
    encrypted: { id, folderId, type: 1, name: "2.x", attachments: [{}] },
  });
  const folder = { id: "f", encrypted: { id: "f", name: "2.y" } };
  expect(
    importRequest({ ciphers: [record("a", null), record("b", "f")], folders: [folder] }),
  ).toEqual({
    ciphers: [
      { type: 1, name: "2.x" },
      { type: 1, name: "2.x" },
    ],
    folders: [{ name: "2.y" }],
    folderRelationships: [{ key: 1, value: 0 }],
  });
});

it("takes only a plain http(s) address", () => {
  expect(parseServerAddress(" https://vault.example.com/ ")).toBe("https://vault.example.com");
  expect(parseServerAddress("http://10.0.0.1:8080/base")).toBe("http://10.0.0.1:8080/base");
  expect(parseServerAddress("https://example.com/?")).toBe("https://example.com");
  expect(parseServerAddress("https://example.com/base/#")).toBe("https://example.com/base");
  for (const text of [
    undefined,
    "",
    "vault.example.com",
    "file:///etc/passwd",
    "https://user:secret@example.com",
    "https://example.com/?a=1",
  ]) {
    expect(() => parseServerAddress(text)).toThrow("SERVER_URL");
  }
});
