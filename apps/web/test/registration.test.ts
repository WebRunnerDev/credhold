import { env } from "cloudflare:workers";
import { pbkdf2Sync } from "node:crypto";
import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendAndSettle } from "./send";

// The requests have the shape that the official clients send: the Bitwarden SDK of the extension, the
// desktop app and the web (v2 accounts), and the phones (v1 accounts). The ciphertext is made up.

const EMAIL = "alice@example.com";
const CLIENT_HASH = "Y2xpZW50LXNpZGUtaGFzaA==";

const post = (step: string, body: unknown, settings: Partial<Env> = { REGISTRATION: "open" }) =>
  sendAndSettle(
    `/identity/accounts/register/${step}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    settings,
  );

const askForToken = async (email = EMAIL, name: string | null = "Alice"): Promise<string> => {
  const body = { email, name, receiveMarketingEmails: false };
  const response = await post("send-verification-email", body);
  expect(response.status).toBe(200);
  return response.json();
};

const kdf = { kdfType: 0, iterations: 600_000 };

/** The email goes as typed, and the salt as the clients make it from the email. */
const v2Registration = (emailVerificationToken: string, email = EMAIL) => ({
  email,
  emailVerificationToken,
  masterPasswordHint: "the usual",
  masterPasswordAuthentication: {
    kdf,
    salt: email.trim().toLowerCase(),
    masterPasswordAuthenticationHash: CLIENT_HASH,
  },
  masterPasswordUnlock: {
    kdf,
    salt: email.trim().toLowerCase(),
    masterKeyWrappedUserKey: "wrapped-user-key",
    containedKeyId: "5236cc3bb8b0878ad972f6897581402c",
  },
  accountKeys: {
    userKeyEncryptedAccountPrivateKey: "wrapped-private-key",
    accountPublicKey: "public-key",
    publicKeyEncryptionKeyPair: {
      wrappedPrivateKey: "wrapped-private-key",
      publicKey: "public-key",
      signedPublicKey: "signed-public-key",
    },
    signatureKeyPair: {
      signatureAlgorithm: "mldsa44",
      wrappedSigningKey: "wrapped-signing-key",
      verifyingKey: "verifying-key",
    },
    securityState: { securityState: "security-state", securityVersion: 2 },
  },
});

// Nothing gives a stored account back over HTTP until sign-in exists, so the tests read the table.
const readUsers = async () =>
  (await env.DB.prepare("SELECT * FROM users ORDER BY email").all<Record<string, string>>())
    .results;

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

it("creates an account in the three steps of the protocol", async () => {
  const token = await askForToken();

  const clicked = await post("verification-email-clicked", {
    email: EMAIL,
    emailVerificationToken: token,
  });
  expect(clicked.status).toBe(200);

  const finished = await post("finish", v2Registration(token));
  expect(finished.status).toBe(200);
  expect(await finished.json()).toEqual({ object: "registerFinish" });

  expect(await readUsers()).toMatchObject([
    { email: EMAIL, name: "Alice", master_password_hint: "the usual" },
  ]);
});

const register = async (body: Record<string, unknown> = {}, settings?: Partial<Env>) =>
  post("finish", { ...v2Registration(await askForToken()), ...body }, settings);

const messageOf = async (response: Response) => {
  const body = await response.json<{ message: string; validationErrors: unknown }>();
  // Clients show the first of the validation errors rather than the message.
  expect(body).toMatchObject({
    validationErrors: { "": [body.message] },
    errorModel: { message: body.message, object: "error" },
    object: "error",
  });
  return body.message;
};

const NOT_ALLOWED = "Registration not allowed or user already exists";

/** What a phone sends: a v1 account, with the names in the mixed case of the Android app. */
const v1Registration = (emailVerificationToken: string) => ({
  email: EMAIL,
  emailVerificationToken,
  masterPasswordHint: null,
  userAsymmetricKeys: { publicKey: "public-key", encryptedPrivateKey: "wrapped-private-key" },
  MasterPasswordAuthentication: {
    Kdf: { ...kdf, memory: null, parallelism: null },
    MasterPasswordAuthenticationHash: CLIENT_HASH,
    Salt: EMAIL,
  },
  MasterPasswordUnlock: {
    kdf: { ...kdf, memory: null, parallelism: null },
    salt: EMAIL,
    masterKeyWrappedUserKey: "wrapped-user-key",
    containedKeyId: null,
  },
});

const toPascalCase = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name.replace(/^./, (letter) => letter.toUpperCase()),
      toPascalCase(field),
    ]),
  );
};

const storedJson = async (column: string) => JSON.parse((await readUsers())[0]?.[column] ?? "null");

const allow = (email: string) =>
  env.DB.prepare("INSERT INTO email_allowlist VALUES (?)").bind(email).run();

beforeEach(async () => {
  await env.DB.exec("DELETE FROM email_allowlist");
});

describe("the token of the first step", () => {
  // The iOS app takes the body as it is, so quotes would become a part of the token.
  it("is plain text unless the client asks for JSON", async () => {
    const response = await sendAndSettle(
      "/identity/accounts/register/send-verification-email",
      { method: "POST", body: JSON.stringify({ email: EMAIL, name: "Алиса 🦊" }) },
      { REGISTRATION: "open" },
    );

    expect(response.headers.get("Content-Type")).toContain("text/plain");
    const token = await response.text();
    expect(token).toMatch(/^[\w-]+$/);
    expect((await post("finish", v2Registration(token))).status).toBe(200);
    expect(await readUsers()).toMatchObject([{ name: "Алиса 🦊" }]);
  });

  it.each([
    ["of another email", () => askForToken("bob@example.com")],
    ["that we never gave", async () => "nonsense"],
    ["that is empty", async () => ""],
  ])("is refused by the later steps when it is one %s", async (_, getToken) => {
    const token = await getToken();

    const clicked = await post("verification-email-clicked", {
      email: EMAIL,
      emailVerificationToken: token,
    });
    expect(clicked.status).toBe(400);
    // The Android app looks for this word to offer a new start.
    expect(await messageOf(clicked)).toContain("Expired");

    const finished = await post("finish", v2Registration(token));
    expect(finished.status).toBe(400);
    expect(await messageOf(finished)).toContain("Expired");
    expect(await readUsers()).toEqual([]);
  });
});

it("accepts field names in PascalCase at every step", async () => {
  const started = await post("send-verification-email", { Email: EMAIL, Name: "Alice" });
  const token = await started.json<string>();
  const clicked = await post("verification-email-clicked", {
    Email: EMAIL,
    EmailVerificationToken: token,
  });
  expect(clicked.status).toBe(200);
  expect((await post("finish", toPascalCase(v2Registration(token)))).status).toBe(200);

  expect(await readUsers()).toMatchObject([{ email: EMAIL, name: "Alice" }]);
  const { accountKeys, masterPasswordUnlock } = v2Registration(token);
  expect(await storedJson("account_keys")).toEqual(accountKeys);
  expect(await storedJson("master_password_unlock")).toEqual(masterPasswordUnlock);
});

it("stores a salted hash of the client's hash, and how it was made", async () => {
  await register();
  const otherToken = await askForToken("bob@example.com");
  const bob = v2Registration(otherToken, "bob@example.com");
  expect((await post("finish", bob)).status).toBe(200);

  const users = await readUsers();
  expect(users).toHaveLength(2);
  for (const user of users) {
    expect(user).toMatchObject({
      password_hash_algorithm: "PBKDF2-SHA512",
      password_hash_iterations: 100_000,
    });
    const salt = Buffer.from(user.password_salt ?? "", "base64");
    expect(salt).toHaveLength(16);
    expect(user.password_hash).toBe(
      pbkdf2Sync(CLIENT_HASH, salt, 100_000, 32, "sha512").toString("base64"),
    );
  }
  expect(users[0]?.password_salt).not.toBe(users[1]?.password_salt);
  expect(JSON.stringify(users)).not.toContain(CLIENT_HASH);
});

describe("the keys of the account", () => {
  it("are stored for a v2 account with the fields the server does not know", async () => {
    const { accountKeys, masterPasswordUnlock } = v2Registration("");
    const keys = {
      ...accountKeys,
      publicKeyEncryptionKeyPair: { ...accountKeys.publicKeyEncryptionKeyPair, newInPair: "a" },
      newKey: { wrapped: ["b", { deep: 1 }] },
    };
    const unlock = { ...masterPasswordUnlock, kdf: { ...kdf, newInKdf: true }, newInUnlock: "c" };

    const response = await register({ accountKeys: keys, masterPasswordUnlock: unlock });

    expect(response.status).toBe(200);
    expect(await storedJson("account_keys")).toEqual(keys);
    expect(await storedJson("master_password_unlock")).toEqual(unlock);
  });

  it("are stored with what is inside a field the server does not know untouched", async () => {
    const { accountKeys, masterPasswordUnlock } = v2Registration("");
    const unknown = { Foo: 1, foo: 2, list: [{ ABC: 1 }] };

    const response = await register({
      accountKeys: { ...accountKeys, NewKey: unknown },
      masterPasswordUnlock: { ...masterPasswordUnlock, kdf: { ...kdf, NewInKdf: unknown } },
    });

    expect(response.status).toBe(200);
    expect(await storedJson("account_keys")).toEqual({ ...accountKeys, newKey: unknown });
    expect(await storedJson("master_password_unlock")).toEqual({
      ...masterPasswordUnlock,
      kdf: { ...kdf, newInKdf: unknown },
    });
  });

  it("are stored with both of two unknown fields whose names differ only in case", async () => {
    const keys = { ...v2Registration("").accountKeys, NewKey: "a", newKey: "b" };

    expect((await register({ accountKeys: keys })).status).toBe(200);
    expect(await storedJson("account_keys")).toEqual(keys);
  });

  it("are stored for a v1 account of a phone in the same shape", async () => {
    const registration = v1Registration(await askForToken());
    const response = await post("finish", {
      ...registration,
      userAsymmetricKeys: { ...registration.userAsymmetricKeys, newInPair: "a" },
    });

    expect(response.status).toBe(200);
    expect(await storedJson("account_keys")).toEqual({
      publicKeyEncryptionKeyPair: {
        publicKey: "public-key",
        wrappedPrivateKey: "wrapped-private-key",
        newInPair: "a",
      },
    });
    expect(await storedJson("master_password_unlock")).toEqual(registration.MasterPasswordUnlock);
  });

  it("may be wrapped under Argon2id", async () => {
    const argon2id = { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 };
    const { masterPasswordAuthentication, masterPasswordUnlock } = v2Registration("");

    const response = await register({
      masterPasswordAuthentication: { ...masterPasswordAuthentication, kdf: argon2id },
      masterPasswordUnlock: { ...masterPasswordUnlock, kdf: argon2id },
    });

    expect(response.status).toBe(200);
    expect(await storedJson("master_password_unlock")).toMatchObject({ kdf: argon2id });
  });
});

describe("by the list", () => {
  describe.each([
    ["allowlist", { REGISTRATION: "allowlist" }],
    ["missing", { REGISTRATION: undefined }],
    ["unknown", { REGISTRATION: "Open" }],
  ])("with the setting %s", (_, settings) => {
    it("refuses an email that is not on the list, at the first step and at the last", async () => {
      await allow("bob@example.com");

      const started = await post("send-verification-email", { email: EMAIL }, settings);
      expect(started.status).toBe(400);
      expect(await messageOf(started)).toBe(NOT_ALLOWED);

      const finished = await register({}, settings);
      expect(finished.status).toBe(400);
      expect(await messageOf(finished)).toBe(NOT_ALLOWED);
      expect(await readUsers()).toEqual([]);
    });
  });

  it("registers an email from the list, however it is typed", async () => {
    await allow(EMAIL);
    const settings = { REGISTRATION: "allowlist" };
    const typed = " Alice@Example.COM ";

    const started = await post("send-verification-email", { email: typed }, settings);
    expect(started.status).toBe(200);
    const token = await started.json<string>();
    const finished = await post("finish", v2Registration(token, typed), settings);

    expect(finished.status).toBe(200);
    expect(await readUsers()).toMatchObject([{ email: EMAIL }]);
  });

  it("does not take an address with a capital letter into the list", async () => {
    await expect(allow("Alice@example.com")).rejects.toThrow("CHECK constraint failed");
  });
});

describe("an email that is already registered", () => {
  it("is refused at the last step, and the first account stays as it was", async () => {
    expect((await register()).status).toBe(200);
    const before = await readUsers();

    const again = await register({ email: "ALICE@example.com", masterPasswordHint: "other" });

    expect(again.status).toBe(400);
    expect(await messageOf(again)).toBe(NOT_ALLOWED);
    expect(await readUsers()).toEqual(before);
  });

  it("cannot be told from a free one before the last step", async () => {
    const steps = async () => {
      const token = await askForToken();
      const body = { email: EMAIL, emailVerificationToken: token };
      return [token, (await post("verification-email-clicked", body)).status];
    };
    const free = await steps();
    await register();

    expect(await steps()).toEqual(free);
  });

  it("is registered once when two requests come together", async () => {
    const statuses = (await Promise.all([register(), register()])).map(({ status }) => status);

    expect(statuses.sort()).toEqual([200, 400]);
    expect(await readUsers()).toHaveLength(1);
  });
});

describe("a request that cannot make a working account", () => {
  const { accountKeys, masterPasswordAuthentication, masterPasswordUnlock } = v2Registration("");
  const withKdf = (changed: object) => ({
    masterPasswordAuthentication: { ...masterPasswordAuthentication, kdf: changed },
    masterPasswordUnlock: { ...masterPasswordUnlock, kdf: changed },
  });

  it.each([
    ["without keys", { accountKeys: undefined }],
    ["with half of the v2 keys", { accountKeys: { ...accountKeys, securityState: null } }],
    [
      "with a blank wrapped key",
      { masterPasswordUnlock: { ...masterPasswordUnlock, masterKeyWrappedUserKey: " " } },
    ],
    ["without a password hash", { masterPasswordAuthentication: { kdf, salt: EMAIL } }],
    [
      "with two different KDFs",
      { masterPasswordUnlock: { ...masterPasswordUnlock, kdf: { ...kdf, iterations: 700_000 } } },
    ],
    [
      "with the salt of another email",
      { masterPasswordUnlock: { ...masterPasswordUnlock, salt: "bob@example.com" } },
    ],
    ["with too few PBKDF2 iterations", withKdf({ kdfType: 0, iterations: 5000 })],
    ["with Argon2id without memory", withKdf({ kdfType: 1, iterations: 6, parallelism: 4 })],
    ["with an unknown KDF", withKdf({ kdfType: 2, iterations: 600_000 })],
    ["with a hint that is too long", { masterPasswordHint: "h".repeat(51) }],
    [
      "in the format from before the current clients",
      {
        masterPasswordAuthentication: undefined,
        masterPasswordUnlock: undefined,
        masterPasswordHash: CLIENT_HASH,
        userSymmetricKey: "key",
        kdf: 0,
        kdfIterations: 600_000,
      },
    ],
  ])("is refused: %s", async (_, change) => {
    const response = await register(change);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBeTruthy();
    expect(await readUsers()).toEqual([]);
  });

  it.each([
    ["no email", { name: "Alice" }],
    ["something else for an email", { email: "alice" }],
    ["a name that is too long", { email: EMAIL, name: "a".repeat(51) }],
    ["no JSON", "{"],
    ["JSON that is not an object", "null"],
    ["JSON nested too deep", `${"[".repeat(100_000)}${"]".repeat(100_000)}`],
  ])("is refused at the first step: %s", async (_, body) => {
    const response = await post("send-verification-email", body);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBeTruthy();
  });

  it("is refused when a field the server does not know is nested too deep", async () => {
    const { accountKeys, ...registration } = v2Registration(await askForToken());
    const deep = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;
    const keys = JSON.stringify(accountKeys).replace(/}$/, `,"newKey":${deep}}`);
    const body = JSON.stringify(registration).replace(/}$/, `,"accountKeys":${keys}}`);

    const response = await post("finish", body);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBeTruthy();
    expect(await readUsers()).toEqual([]);
  });

  it("is refused when it is larger than an account can be", async () => {
    const response = await register({ filler: "a".repeat(300 * 1024) });

    expect(response.status).toBe(413);
    expect(await messageOf(response)).toBeTruthy();
  });
});

it("keeps a blank hint out of the account", async () => {
  await register({ masterPasswordHint: "  " });

  expect(await readUsers()).toMatchObject([{ master_password_hint: null }]);
});

it("does not write the account to the logs when the database fails", async () => {
  const token = await askForToken();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await env.DB.exec("ALTER TABLE users RENAME TO away");
  try {
    const response = await post("finish", v2Registration(token));

    expect(response.status).toBe(500);
    expect(await messageOf(response)).toBe("Internal server error");
    expect(log).toHaveBeenCalled();
    const logged = inspect(log.mock.calls, { depth: 10 });
    expect(logged).toContain("no such table");
    expect(logged).not.toMatch(/alice|wrapped-user-key/i);
  } finally {
    log.mockRestore();
    await env.DB.exec("ALTER TABLE away RENAME TO users");
  }
});

it("lets an official client read a refusal", async () => {
  const response = await sendAndSettle(
    "/identity/accounts/register/send-verification-email",
    {
      method: "POST",
      headers: { Origin: "bw-desktop-file://bundle" },
      body: JSON.stringify({ email: EMAIL }),
    },
    { REGISTRATION: "allowlist" },
  );

  expect(response.status).toBe(400);
  expect(response.headers.get("access-control-allow-origin")).toBe("bw-desktop-file://bundle");
});
