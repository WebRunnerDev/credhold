import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIENT_HASH,
  EMAIL,
  kdf,
  messageOf,
  register,
  toPascalCase,
  v1Registration,
  v2Registration,
} from "./accounts";
import { codeFor, PROVIDER, signInWith, turnOn } from "./authenticator";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, passwordForm, refresh, signIn, type Tokens } from "./sign-in";

// The requests have the shape that the Bitwarden SDK sends: crates/bitwarden-user-crypto-management/
// src/key_rotation of bitwarden/sdk-internal. The ciphertext is made up.

const START = Date.parse("2027-01-10T12:00:00Z");
const SECOND = 1000;
const BOB = "bob@example.com";
/** Signing in again on a device ends its session, so what looks from outside has its own. */
const TABLET = "5b1d7c55-2d0e-4a43-9a57-3f3b8f0f2b22";
const PHONE = "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11";
const MISSING = "bc020600-0000-4000-8000-000000000000";
const OLD_KEY_ID = v2Registration("").masterPasswordUnlock.containedKeyId;
const NEW_KEY_ID = "0123456789abcdef0123456789abcdef";
const NEW_HASH = "bmV3LWNsaWVudC1oYXNo";
const KEYS_PATH = "/api/accounts/key-management/rotate-user-keys";
const PASSWORD_PATH = "/api/accounts/key-management/rotate-user-account-keys";

type Item = Record<string, unknown> & { id: string; name: string; revisionDate: string };
interface Vault {
  ciphers: Item[];
  folders: Item[];
}

let token: string;

const succeed = async <T>(response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  return answer.json<T>();
};

const synced = (sessionToken = token) =>
  succeed<Vault & { userDecryption: object; profile: object }>(
    callApi("/api/sync?excludeDomains=true", sessionToken),
  );

const login = { type: 1, login: { username: "old-username" }, reprompt: 0 };
const create = (name: string, change: object = {}, sessionToken = token) =>
  succeed<Item>(callApi("/api/ciphers", sessionToken, { ...login, name, ...change }));
const createFolder = (name: string, sessionToken = token) =>
  succeed<Item>(callApi("/api/folders", sessionToken, { name }));

/** As the SDK seals a record for a v2 key. The dates and the folder go along, as it sends them. */
const reencrypted = ({ id, name, revisionDate, archivedDate, folderId }: Item) => ({
  id,
  type: 1,
  // What the SDK sends in a rotation, whoever the user is.
  encryptedFor: "00000000-0000-0000-0000-000000000000",
  encryptedByKeyId: NEW_KEY_ID,
  data: JSON.stringify({ format_version: 1, sealed: `new ${name}` }),
  folderId,
  reprompt: 0,
  fields: [],
  passwordHistory: [],
  attachments2: {},
  lastKnownRevisionDate: revisionDate,
  archivedDate,
});

const accountData = ({ ciphers, folders }: Vault) => ({
  ciphers: ciphers.map(reencrypted),
  folders: folders.map(({ id, name }) => ({ id, name: `new ${name}` })),
  sends: [],
});

const accountKeys = {
  publicKeyEncryptionKeyPair: {
    wrappedPrivateKey: "7.new-private-key",
    publicKey: "public-key",
    signedPublicKey: "new-signed-public-key",
  },
  signatureKeyPair: {
    signatureAlgorithm: "mldsa44",
    wrappedSigningKey: "7.new-signing-key",
    verifyingKey: "verifying-key",
  },
  securityState: { securityState: "new-security-state", securityVersion: 2 },
};

const v1Keys = {
  publicKeyEncryptionKeyPair: { wrappedPrivateKey: "2.new-private-key", publicKey: "public-key" },
};

const otherUnlocks = {
  emergencyAccessUnlockData: [],
  organizationAccountRecoveryUnlockData: [],
  passkeyUnlockData: [],
  deviceKeyUnlockData: [],
};

const keysRequest = (vault: Vault) => ({
  wrappedAccountCryptographicState: accountKeys,
  unlockData: otherUnlocks,
  accountData: accountData(vault),
  unlockMethodData: {
    unlockMethod: 1,
    masterPasswordUnlockData: {
      kdf,
      salt: EMAIL,
      masterKeyWrappedUserKey: "new-user-key",
      containedKeyId: NEW_KEY_ID as string | undefined,
    },
  },
  oldUserKeyId: OLD_KEY_ID as string | undefined,
  newUserKeyId: NEW_KEY_ID as string | undefined,
});

const newPassword = {
  kdfType: 0,
  kdfIterations: 600_000,
  email: EMAIL,
  masterPasswordSalt: EMAIL,
  masterKeyAuthenticationHash: NEW_HASH,
  masterKeyEncryptedUserKey: "new-user-key",
  masterPasswordHint: "the new usual",
  containedKeyId: NEW_KEY_ID as string | undefined,
};

const passwordRequest = (vault: Vault) => ({
  oldMasterKeyAuthenticationHash: CLIENT_HASH,
  accountUnlockData: { masterPasswordUnlockData: newPassword, ...otherUnlocks },
  accountKeys: accountKeys as object,
  accountData: accountData(vault),
  oldUserKeyId: OLD_KEY_ID as string | undefined,
  newUserKeyId: NEW_KEY_ID as string | undefined,
});

const upgradeToken = { wrappedUserKey1: "7.v1-by-v2", wrappedUserKey2: "2.v2-by-v1" };

/** A v1 account that becomes v2, from a client that does not tell the id of the v1 key. */
const upgradeRequest = (vault: Vault, v2UpgradeToken: object | undefined = upgradeToken) => ({
  ...keysRequest(vault),
  oldUserKeyId: undefined,
  unlockData: { ...otherUnlocks, v2UpgradeToken },
});

const done = async (response: Promise<Response>) => {
  const answer = await response;
  expect(answer.status).toBe(200);
  expect(await answer.text()).toBe("");
};

const refused = async (response: Response, status: number, message: string) => {
  expect(response.status).toBe(status);
  expect(await messageOf(response)).toContain(message);
};

const expectAlive = async ({ access_token, refresh_token }: Tokens) => {
  expect((await callApi("/api/accounts/profile", access_token)).status).toBe(200);
  expect((await refresh(refresh_token)).status).toBe(200);
};

const expectOver = async ({ access_token, refresh_token }: Tokens) => {
  expect((await callApi("/api/accounts/profile", access_token)).status).toBe(401);
  expect((await refresh(refresh_token)).status).toBe(400);
};

const at = (seconds: number) => vi.setSystemTime(START + seconds * SECOND);

const startAs = async (registration: Parameters<typeof register>[0]) => {
  await env.DB.exec("DELETE FROM users");
  await register(registration);
  token = (await signIn()).access_token;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await startAs(v2Registration);
});

afterEach(() => {
  vi.useRealTimers();
});

it("tells the client that the new key has to be shared with nobody else", async () => {
  // The SDK refuses to rotate if a list is missing.
  expect(await succeed(callApi("/api/accounts/key-management/key-rotation-data", token))).toEqual({
    organizationPasswordResetKeyData: [],
    emergencyAccessKeyData: [],
    trustedDeviceKeyData: [],
    passkeyKeyData: [],
    object: "keyRotationData",
  });
});

describe.each([
  ["of the keys alone", KEYS_PATH, keysRequest, CLIENT_HASH],
  ["with a new password", PASSWORD_PATH, passwordRequest, NEW_HASH],
])("a rotation %s", (_, path, requestFor, password) => {
  const rotate = (body: object, sessionToken = token) => callApi(path, sessionToken, body);

  it("replaces the keys, and the records and folders wherever they are", async () => {
    const { id: folderId } = await createFolder("home");
    const active = await create("active", { folderId, favorite: true });
    const trashed = await create("trashed");
    const archived = await create("archived", { archivedDate: "2026-11-01T10:00:00.000Z" });
    await callApi(`/api/ciphers/${trashed.id}/delete`, token, undefined, "PUT");
    const before = await synced();
    at(10);

    await done(rotate(requestFor(before)));

    const signedIn = await signIn({ password });
    expect(signedIn).toMatchObject({
      Key: "new-user-key",
      PrivateKey: "7.new-private-key",
      AccountKeys: accountKeys,
      UserDecryptionOptions: {
        masterPasswordUnlock: { masterKeyWrappedUserKey: "new-user-key", kdf, salt: EMAIL },
        userKeyId: NEW_KEY_ID,
      },
    });
    const after = await synced(signedIn.access_token);
    const revisionDate = "2027-01-10T12:00:10.000Z";
    expect(after.folders).toEqual([{ ...before.folders[0], name: "new home", revisionDate }]);
    expect(after.ciphers).toHaveLength(3);
    for (const { id } of [active, trashed, archived]) {
      const old = before.ciphers.find((record) => record.id === id) as Item;
      expect(after.ciphers.find((record) => record.id === id)).toEqual({
        ...old,
        name: null,
        login: null,
        data: reencrypted(old).data,
        fields: [],
        passwordHistory: [],
        revisionDate,
      });
    }
    expect(await succeed(callApi("/api/accounts/revision-date", signedIn.access_token))).toBe(
      START + 10 * SECOND,
    );
  });

  it("ends the other sessions, and keeps the one that made it", async () => {
    const [own, phone] = [await signIn(), await signIn({ deviceIdentifier: PHONE })];

    await done(rotate(requestFor(await synced(own.access_token)), own.access_token));

    await expectOver(phone);
    await expectAlive(own);
  });

  it("asks a remembered device for a code again, and keeps the authenticator", async () => {
    const key = await turnOn(token);
    const remembered = await signInWith(PROVIDER.authenticator, codeFor(key, 1), {
      twoFactorRemember: "1",
    });
    const { TwoFactorToken, access_token } = await remembered.json<Tokens>();

    await done(rotate(requestFor(await synced(access_token)), access_token));

    const response = await signInWith(PROVIDER.remember, String(TwoFactorToken), { password });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ TwoFactorProviders: ["0"] });
  });

  it("keeps the API key", async () => {
    const { apiKey } = await succeed<{ apiKey: string }>(
      callApi("/api/accounts/api-key", token, { masterPasswordHash: CLIENT_HASH }),
    );
    const { profile } = await synced();

    await done(rotate(requestFor(await synced())));

    const response = await askForTokens({
      ...passwordForm,
      grant_type: "client_credentials",
      client_id: `user.${(profile as { id: string }).id}`,
      client_secret: apiKey,
    });
    expect(await response.json()).toMatchObject({ Key: "new-user-key" });
  });

  it("takes more records and folders than fit in one statement", async () => {
    const names = Array.from({ length: 101 }, (_, index) => `item ${index}`);
    await callApi("/api/ciphers/import", token, {
      ciphers: names.map((name) => ({ ...login, name })),
      folders: names.map((name) => ({ name })),
      folderRelationships: [],
    });
    const before = await synced();

    await done(rotate(requestFor(before)));

    const after = await synced();
    const dataOf = ({ ciphers }: Vault) => new Map(ciphers.map(({ id, data }) => [id, data]));
    expect(dataOf(after)).toEqual(
      new Map(before.ciphers.map((record) => [record.id, reencrypted(record).data])),
    );
    expect(after.folders.map(({ name }) => name).sort()).toEqual(
      names.map((name) => `new ${name}`).sort(),
    );
  });

  it("passes over a record and a folder that have been deleted since the client synced", async () => {
    const [record, folder] = [await create("gone"), await createFolder("gone")];
    await create("kept");
    const before = await synced();
    await callApi(`/api/ciphers/${record.id}`, token, undefined, "DELETE");
    await callApi(`/api/folders/${folder.id}`, token, undefined, "DELETE");

    await done(rotate(requestFor(before)));

    const { ciphers, folders } = await synced();
    expect(ciphers).toHaveLength(1);
    expect(folders).toEqual([]);
  });

  describe("is refused, and changes nothing,", () => {
    let vault: Vault;
    let phone: Tokens;

    beforeEach(async () => {
      await createFolder("home");
      await create("bank");
      await create("mail");
      vault = await synced();
      phone = await signIn({ deviceIdentifier: PHONE });
    });

    const expectRefusal = async (body: object, status: number, message: string) => {
      const before = await synced();
      at(10);
      await refused(await rotate(body), status, message);
      expect(await synced()).toEqual(before);
      await expectAlive(phone);
      expect(await signIn({ deviceIdentifier: TABLET })).toMatchObject({
        Key: "wrapped-user-key",
      });
    };

    it.each([
      ["an active record", undefined],
      ["a record in the trash", "delete"],
      ["a record in the archive", "archive"],
    ])("without %s", async (_, state) => {
      const missing = vault.ciphers[0]?.id;
      if (state) await callApi(`/api/ciphers/${missing}/${state}`, token, undefined, "PUT");
      const ciphers = vault.ciphers.filter(({ id }) => id !== missing);

      await expectRefusal(
        requestFor({ ...vault, ciphers }),
        400,
        "All existing ciphers must be included in the rotation",
      );
    });

    it("without a folder", async () => {
      await expectRefusal(
        requestFor({ ...vault, folders: [] }),
        400,
        "All existing folders must be included in the rotation",
      );
    });

    it("with an old copy of a record", async () => {
      const [edited] = vault.ciphers as [Item];
      at(5);
      const change = { ...login, name: "edited" };
      expect((await callApi(`/api/ciphers/${edited.id}`, token, change, "PUT")).status).toBe(200);

      await expectRefusal(requestFor(vault), 400, "The client copy of this cipher is out of date");
    });

    it("from another key than the current one", async () => {
      const body = { ...requestFor(vault), oldUserKeyId: "f".repeat(32) };

      await expectRefusal(body, 409, "The user key being rotated is not the current user key");
    });

    it("with a record encrypted by another key than the new one", async () => {
      const body = requestFor(vault);
      const [first, ...others] = body.accountData.ciphers;
      const ciphers = [{ ...first, encryptedByKeyId: OLD_KEY_ID }, ...others];

      await expectRefusal(
        { ...body, accountData: { ...body.accountData, ciphers } },
        400,
        "Cipher was not encrypted with the current user key",
      );
    });

    it("with a new key id that is not of the wrapped key", async () => {
      const body = { ...requestFor(vault), newUserKeyId: "f".repeat(32) };
      const ciphers = body.accountData.ciphers.map(({ encryptedByKeyId, ...record }) => record);

      await expectRefusal(
        { ...body, accountData: { ...body.accountData, ciphers } },
        400,
        "Invalid user key sent in master-password unlock data.",
      );
    });

    it("with a record or a folder of another user", async () => {
      await register((emailToken) => v2Registration(emailToken, BOB));
      const bob = (await signIn({ username: BOB })).access_token;
      const [record, folder] = [await create("of Bob", {}, bob), await createFolder("of Bob", bob)];
      const bobs = await synced(bob);

      const withRecord = { ...vault, ciphers: [...vault.ciphers, record] };
      await expectRefusal(requestFor(withRecord), 404, "Resource not found.");
      const withFolder = { ...vault, folders: [...vault.folders, folder] };
      await expectRefusal(requestFor(withFolder), 404, "Resource not found.");
      expect(await synced(bob)).toEqual(bobs);
    });

    it("with a record too large to be stored", async () => {
      const body = requestFor(vault);
      const [first, ...others] = body.accountData.ciphers;
      const ciphers = [{ ...first, notes: "x".repeat(2_000_000) }, ...others];

      await expectRefusal(
        { ...body, accountData: { ...body.accountData, ciphers } },
        400,
        "The record is too large to be stored",
      );
    });

    // The vault is written before the user: a failure there must take the vault back.
    it.each(["folders", "users"])("because the database fails on %s", async (table) => {
      await env.DB.exec(
        `CREATE TRIGGER fail BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT, 'full'); END`,
      );
      const before = await synced();
      try {
        await refused(await rotate(requestFor(vault)), 500, "Internal server error");
      } finally {
        await env.DB.exec("DROP TRIGGER fail");
      }
      expect(await synced()).toEqual(before);
      await expectAlive(phone);
      expect(await signIn({ deviceIdentifier: TABLET })).toMatchObject({
        Key: "wrapped-user-key",
      });
    });
  });

  it("goes through on only one of two devices at once, whole", async () => {
    await create("bank");
    await createFolder("home");
    const vault = await synced();
    const sessions = [await signIn(), await signIn({ deviceIdentifier: PHONE })];
    at(1);
    const bodyOf = (index: number) =>
      JSON.parse(
        JSON.stringify(requestFor(vault))
          .replaceAll("new-user-key", `user-key-${index}`)
          .replaceAll("new bank", `bank-${index}`)
          .replaceAll("new home", `home-${index}`),
      );

    const responses = await Promise.all(
      sessions.map(({ access_token }, index) => rotate(bodyOf(index), access_token)),
    );

    const winner = responses.findIndex(({ status }) => status === 200);
    expect(responses.filter(({ status }) => status === 200)).toHaveLength(1);
    const signedIn = await signIn({ password });
    expect(signedIn).toMatchObject({ Key: `user-key-${winner}` });
    const { ciphers, folders } = await synced(signedIn.access_token);
    expect(ciphers[0]?.data).toContain(`bank-${winner}`);
    expect(folders[0]?.name).toBe(`home-${winner}`);
  });

  it("of a v1 account that becomes v2 without a token ends the other sessions", async () => {
    await startAs(v1Registration);
    await create("bank");
    const phone = await signIn({ deviceIdentifier: PHONE });

    await done(rotate({ ...requestFor(await synced()), oldUserKeyId: undefined }));

    await expectOver(phone);
    expect(await signIn({ password })).toMatchObject({ AccountKeys: accountKeys });
  });

  it("reads field names in PascalCase", async () => {
    const pascalCase = toPascalCase(requestFor(await synced())) as object;
    // toPascalCase makes objects of the lists.
    const AccountData = { Ciphers: [], Folders: [], Sends: [] };

    await done(rotate({ ...pascalCase, AccountData }));

    expect(await signIn({ password })).toMatchObject({ Key: "new-user-key" });
  });

  describe("does not change the key pairs:", () => {
    const { publicKeyEncryptionKeyPair, signatureKeyPair } = accountKeys;

    it.each<[string, object, string]>([
      [
        "another public key",
        {
          ...accountKeys,
          publicKeyEncryptionKeyPair: { ...publicKeyEncryptionKeyPair, publicKey: "other" },
        },
        "Changing the asymmetric keypair is not possible",
      ],
      [
        "another verifying key",
        { ...accountKeys, signatureKeyPair: { ...signatureKeyPair, verifyingKey: "other" } },
        "Changing the verifying key is not possible",
      ],
      [
        "a private key still under a v1 key",
        {
          ...accountKeys,
          publicKeyEncryptionKeyPair: { ...publicKeyEncryptionKeyPair, wrappedPrivateKey: "2.old" },
        },
        "The private keys are not encrypted with a v2 user key",
      ],
    ])("%s", async (_, keys, message) => {
      const body = { ...requestFor(await synced()) };
      const name = "accountKeys" in body ? "accountKeys" : "wrappedAccountCryptographicState";

      await refused(await rotate({ ...body, [name]: keys }), 400, message);

      expect(await signIn()).toMatchObject({ PrivateKey: "wrapped-private-key" });
    });
  });
});

describe("a rotation with a new password", () => {
  const rotate = (body: object) => callApi(PASSWORD_PATH, token, body);

  it("stops the old password from signing in", async () => {
    await done(rotate(passwordRequest(await synced())));

    await refused(await askForTokens(passwordForm), 400, "Username or password is incorrect");
  });

  it.each<[string, object, string]>([
    [
      "the wrong current password",
      { oldMasterKeyAuthenticationHash: "d3Jvbmc=" },
      "Invalid password",
    ],
    [
      "another KDF",
      {
        accountUnlockData: { masterPasswordUnlockData: { ...newPassword, kdfIterations: 700_000 } },
      },
      "The provided master password unlock data is not valid for this user.",
    ],
    [
      "another salt",
      {
        accountUnlockData: {
          masterPasswordUnlockData: { ...newPassword, masterPasswordSalt: BOB },
        },
      },
      "The provided master password unlock data is not valid for this user.",
    ],
  ])("is refused with %s", async (_, wrong, message) => {
    await refused(await rotate({ ...passwordRequest(await synced()), ...wrong }), 400, message);

    expect(await signIn()).toMatchObject({ Key: "wrapped-user-key" });
  });

  it("cannot take a v2 account back to v1", async () => {
    const body = { ...passwordRequest(await synced()), accountKeys: v1Keys };

    await refused(await rotate(body), 400, "Cannot downgrade an account from v2 to v1");
  });

  it("keeps a v1 account on v1 when the client does", async () => {
    await startAs(v1Registration);
    await create("bank");
    const body = passwordRequest(await synced());
    const { containedKeyId, ...password } = newPassword;

    await done(
      rotate({
        ...body,
        accountUnlockData: { masterPasswordUnlockData: password, ...otherUnlocks },
        accountKeys: v1Keys,
        accountData: {
          ...body.accountData,
          ciphers: body.accountData.ciphers.map(({ encryptedByKeyId, data, ...record }) => ({
            ...record,
            name: "2.new-name",
            login: { username: "2.new-username" },
          })),
        },
        oldUserKeyId: undefined,
        newUserKeyId: undefined,
      }),
    );

    const signedIn = await signIn({ password: NEW_HASH });
    expect(signedIn).toMatchObject({
      Key: "new-user-key",
      PrivateKey: "2.new-private-key",
      AccountKeys: { signatureKeyPair: null, securityState: null },
    });
    expect(signedIn.UserDecryptionOptions).not.toHaveProperty("userKeyId");
    expect((await synced(signedIn.access_token)).ciphers).toMatchObject([
      { name: "2.new-name", login: { username: "2.new-username" } },
    ]);
  });
});

describe("a rotation of the keys alone", () => {
  const rotate = (body: object) => callApi(KEYS_PATH, token, body);

  it("that makes a v1 account v2 keeps the sessions, and gives them the token", async () => {
    await startAs(v1Registration);
    await create("bank");
    const phone = await signIn({ deviceIdentifier: PHONE });

    await done(rotate(upgradeRequest(await synced())));

    await expectAlive(phone);
    const { userDecryption, profile, ciphers } = await synced(phone.access_token);
    expect(userDecryption).toMatchObject({ v2UpgradeToken: upgradeToken, userKeyId: NEW_KEY_ID });
    expect(profile).toMatchObject({ accountKeys });
    expect(ciphers[0]?.data).toContain("new bank");
    expect(await signIn()).toMatchObject({
      Key: "new-user-key",
      UserDecryptionOptions: { v2UpgradeToken: upgradeToken },
    });
  });

  it("clears the token at the next rotation, and takes none for a v2 account", async () => {
    await startAs(v1Registration);
    await done(rotate(upgradeRequest(await synced())));
    const phone = await signIn({ deviceIdentifier: PHONE });

    await done(rotate({ ...upgradeRequest(await synced()), oldUserKeyId: NEW_KEY_ID }));

    expect((await synced()).userDecryption).not.toHaveProperty("v2UpgradeToken");
    await expectOver(phone);
  });

  it("cannot leave the account on v1", async () => {
    await startAs(v1Registration);
    const body = { ...upgradeRequest(await synced()), wrappedAccountCryptographicState: v1Keys };

    await refused(await rotate(body), 400, "wrappedAccountCryptographicState");
  });

  it("is refused for an account that opens in another way than with a password", async () => {
    const body = { ...keysRequest(await synced()), unlockMethodData: { unlockMethod: 0 } };

    await refused(await rotate(body), 400, "Only a master password can unlock the account");
  });
});

it("refuses a rotation with an id that is no id", async () => {
  const body = keysRequest({ ciphers: [], folders: [] });
  const folders = [{ id: "home", name: "new home" }];

  await refused(
    await callApi(KEYS_PATH, token, { ...body, accountData: { ciphers: [], folders } }),
    400,
    "accountData.folders.0.id",
  );
  // One that is, but of nothing, is passed over.
  const missing = [{ id: MISSING, name: "new home" }];
  await done(
    callApi(KEYS_PATH, token, { ...body, accountData: { ciphers: [], folders: missing } }),
  );
});

describe("a write that began before a rotation and ends after it", () => {
  /**
   * Sends a request but holds back its body, does something else once the server waits for the body,
   * and only then lets it through.
   */
  const sendAround = async (
    { path, method = "POST", body }: { path: string; method?: string; body: object },
    meanwhile: () => Promise<unknown>,
  ) => {
    const waiting = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const stream = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          waiting.resolve();
          await released.promise;
          controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
          controller.close();
        },
      },
      // Otherwise the stream is asked for its first part before the server reads it.
      { highWaterMark: 0 },
    );
    const response = sendAndSettle(path, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      body: stream,
    });
    await waiting.promise;
    try {
      await meanwhile();
    } finally {
      released.resolve();
    }
    return response;
  };

  let phone: string;
  let record: Item;
  let folder: Item;

  beforeEach(async () => {
    folder = await createFolder("home");
    record = await create("bank");
    phone = (await signIn({ deviceIdentifier: PHONE })).access_token;
  });

  const imported = (count: number) => ({
    ciphers: Array.from({ length: count }, (_, index) => ({ ...login, name: `late ${index}` })),
    folders: Array.from({ length: count }, (_, index) => ({ name: `late ${index}` })),
    folderRelationships: [{ key: 0, value: 0 }],
  });

  const writes: [string, () => { path: string; method?: string; body: object }][] = [
    [
      "a new record",
      () => ({
        path: "/api/ciphers",
        body: { ...login, name: "late", folderId: folder.id, favorite: true },
      }),
    ],
    [
      "an edit of a record, from a client that does not tell how old its copy is",
      () => ({
        path: `/api/ciphers/${record.id}`,
        method: "PUT",
        body: { ...login, name: "late", folderId: folder.id, favorite: true },
      }),
    ],
    [
      "an edit of a record as fresh as the rotation",
      () => ({
        path: `/api/ciphers/${record.id}`,
        method: "PUT",
        body: { ...login, name: "late", lastKnownRevisionDate: record.revisionDate },
      }),
    ],
    ["a new folder", () => ({ path: "/api/folders", body: { name: "late" } })],
    [
      "an edit of a folder",
      () => ({ path: `/api/folders/${folder.id}`, method: "PUT", body: { name: "late" } }),
    ],
    [
      "an import",
      // More than fit in one statement.
      () => ({ path: "/api/ciphers/import", body: imported(101) }),
    ],
    [
      "an import into a folder that is there",
      () => ({
        path: "/api/ciphers/import",
        body: { ...imported(1), folders: [{ id: folder.id, name: "home" }] },
      }),
    ],
  ];

  it.each(writes)("is refused, and stores nothing: %s", async (_, write) => {
    const stored = async () => [
      await synced(phone),
      await succeed(callApi("/api/accounts/revision-date", phone)),
    ];
    let rotated: unknown;

    const response = await sendAround(write(), async () => {
      at(1);
      await done(callApi(KEYS_PATH, phone, keysRequest(await synced(phone))));
      rotated = await stored();
      at(2);
    });

    expect(response.status).toBe(400);
    expect((await response.json<{ message: string }>()).message).toMatch(/sync.* try again/i);
    expect(await stored()).toEqual(rotated);
  });

  it.each(writes)("goes through if only the password was changed: %s", async (_, write) => {
    const response = await sendAround(write(), async () => {
      const authenticationData = { kdf, masterPasswordAuthenticationHash: NEW_HASH, salt: EMAIL };
      const unlockData = { kdf, salt: EMAIL, masterKeyWrappedUserKey: "rewrapped-user-key" };
      await done(
        callApi("/api/accounts/password", phone, {
          masterPasswordHash: CLIENT_HASH,
          authenticationData,
          unlockData,
        }),
      );
    });

    expect(response.status).toBe(200);
    expect(JSON.stringify(await synced(phone))).toContain("late");
  });
});
