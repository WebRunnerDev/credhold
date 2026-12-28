import { env } from "cloudflare:workers";
import { pbkdf2Sync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { sendAndSettle } from "./send";
import { askForTokens, claimsOf, DEVICE, passwordForm, signIn } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

const WRONG_PASSWORD = "Username or password is incorrect. Try again";
const answeredKdf = { ...kdf, memory: null, parallelism: null };

it("gives a v2 account its tokens, its wrapped keys and what unlocks them", async () => {
  await register();

  const { access_token, refresh_token, ...answer } = await signIn();

  const { accountKeys } = v2Registration("");
  expect(answer).toEqual({
    expires_in: 7200,
    token_type: "Bearer",
    scope: "api offline_access",
    Key: "wrapped-user-key",
    PrivateKey: "wrapped-private-key",
    Kdf: 0,
    KdfIterations: 600_000,
    KdfMemory: null,
    KdfParallelism: null,
    ForcePasswordReset: false,
    MasterPasswordPolicy: { Object: "masterPasswordPolicy" },
    AccountKeys: {
      ...accountKeys,
      publicKeyEncryptionKeyPair: {
        ...accountKeys.publicKeyEncryptionKeyPair,
        object: "publicKeyEncryptionKeyPair",
      },
      signatureKeyPair: { ...accountKeys.signatureKeyPair, object: "signatureKeyPair" },
      object: "privateKeys",
    },
    UserDecryptionOptions: {
      hasMasterPassword: true,
      masterPasswordUnlock: {
        kdf: answeredKdf,
        salt: EMAIL,
        masterKeyWrappedUserKey: "wrapped-user-key",
        masterKeyEncryptedUserKey: "wrapped-user-key",
        containedKeyId: "5236cc3bb8b0878ad972f6897581402c",
      },
      userKeyId: "5236cc3bb8b0878ad972f6897581402c",
      object: "userDecryptionOptions",
    },
  });
  expect(refresh_token).toMatch(/^[\w-]{43,}$/);

  const claims = claimsOf(access_token);
  expect(claims).toMatchObject({
    iss: "https://vault.example.com|login",
    sub: expect.stringMatching(/^[0-9a-f-]{36}$/),
    name: "Алиса 🦊",
    email: EMAIL,
    email_verified: true,
    premium: true,
    sstamp: expect.any(String),
    device: DEVICE,
    client_id: "cli",
    scope: ["api", "offline_access"],
    amr: ["Application"],
  });
  expect(claims.exp - claims.nbf).toBe(7200);
});

it("gives a v1 account of a phone its keys, with null for what only v2 has", async () => {
  await register(v1Registration);

  const answer = await signIn();

  expect(answer).toMatchObject({
    Key: "wrapped-user-key",
    PrivateKey: "wrapped-private-key",
    AccountKeys: {
      publicKeyEncryptionKeyPair: {
        wrappedPrivateKey: "wrapped-private-key",
        publicKey: "public-key",
        signedPublicKey: null,
      },
      signatureKeyPair: null,
      securityState: null,
    },
  });
  // Clients take a missing id, not a null one, for "the server has none".
  expect(answer.UserDecryptionOptions).not.toHaveProperty("userKeyId");
});

it.each([
  ["PascalCase", toPascalCase(passwordForm)],
  [
    "camelCase",
    {
      ...passwordForm,
      ...{ grant_type: "", client_id: "" },
      ...{ grantType: "password", clientId: "cli" },
    },
  ],
  [
    "snake_case",
    {
      ...{ scope: "api offline_access", client_id: "cli", grant_type: "password" },
      ...{ device_type: "25", device_identifier: DEVICE, device_name: "linux" },
      ...{ username: EMAIL, password: CLIENT_HASH },
    },
  ],
])("reads the field names of the form in %s", async (_, form) => {
  await register();
  const filled = Object.entries(form as Record<string, string>).filter(([, value]) => value);

  expect((await askForTokens(Object.fromEntries(filled))).status).toBe(200);
});

it("takes the email however it is typed", async () => {
  await register();

  expect(claimsOf((await signIn({ username: " Alice@Example.COM " })).access_token).email).toBe(
    EMAIL,
  );
});

it("takes a client id and a device name in any script", async () => {
  await register();

  expect(
    claimsOf((await signIn({ client_id: "ж", deviceName: "Телефон" })).access_token).client_id,
  ).toBe("ж");
});

describe("a refusal", () => {
  it("is the same for a wrong password and for an unknown email", async () => {
    await register();
    const refusals = [];
    for (const change of [{ password: "d3Jvbmc=" }, { username: "bob@example.com" }]) {
      const response = await askForTokens({ ...passwordForm, ...change });
      expect(response.status).toBe(400);
      refusals.push(await response.clone().json());
      expect(await messageOf(response)).toBe(WRONG_PASSWORD);
    }

    expect(refusals[0]).toEqual(refusals[1]);
  });

  it("costs as much for an unknown email as for a wrong password", async () => {
    await register();
    const derive = vi.spyOn(crypto.subtle, "deriveBits");
    const costOf = async (change: Partial<typeof passwordForm>) => {
      derive.mockClear();
      await askForTokens({ ...passwordForm, ...change });
      return derive.mock.calls.map(([algorithm]) => ({ ...(algorithm as object), salt: null }));
    };

    try {
      const forWrongPassword = await costOf({ password: "d3Jvbmc=" });
      expect(forWrongPassword).toMatchObject([{ name: "PBKDF2", iterations: 100_000 }]);
      expect(await costOf({ username: "bob@example.com" })).toEqual(forWrongPassword);
    } finally {
      derive.mockRestore();
    }
  });

  it.each(["username", "password", "client_id", "deviceIdentifier", "deviceName", "deviceType"])(
    "comes for a form without %s",
    async (field) => {
      await register();

      const response = await askForTokens({ ...passwordForm, [field]: "" });

      expect(response.status).toBe(400);
      expect(await messageOf(response)).toMatch(/cannot be blank$/);
    },
  );

  it.each(["client_credentials", "authorization_code", "nope", ""])(
    "comes for the grant type '%s'",
    async (grant_type) => {
      const response = await askForTokens({ ...passwordForm, grant_type });

      expect(response.status).toBe(400);
      expect(await messageOf(response)).toBeTruthy();
    },
  );
});

describe("a client too old for v2 accounts", () => {
  const CLI = "25";
  const signInWith = (version: string, change: Partial<typeof passwordForm> = {}) =>
    askForTokens({ ...passwordForm, ...change }, { "Bitwarden-Client-Version": version });
  const isDeviceKnown = async () => {
    const response = await sendAndSettle("/api/devices/knowndevice", {
      headers: {
        "X-Request-Email": Buffer.from(EMAIL).toString("base64url"),
        "X-Device-Identifier": DEVICE,
      },
    });
    return response.json();
  };

  it("is told to update by a v2 account, and its device is not recorded", async () => {
    await register();

    const response = await signInWith("2026.7.0");

    expect(response.status).toBe(400);
    expect(await response.clone().json()).toMatchObject({ error: "invalid_client_version" });
    expect(await messageOf(response)).toBe("Please update your app to continue using Bitwarden");
    expect(await isDeviceKnown()).toBe(false);
  });

  // The device types are those of the DeviceType enum of the official clients.
  it.each([
    ["CLI", CLI, "2026.10.0", "2026.10.1"],
    ["Android", "0", "2026.9.12", "2026.10.1"],
    ["Windows", "6", "2026.10.1", "2026.10.2"],
    ["macOS", "7", "2026.10.1", "2026.10.2"],
    ["Linux", "8", "2026.10.1", "2026.10.2"],
    ["UWP", "16", "2026.10.1", "2026.10.2"],
  ])("is on %s any before the first that opens them", async (_, deviceType, last, first) => {
    await register();

    expect((await signInWith(last, { deviceType })).status).toBe(400);
    expect((await signInWith(first, { deviceType })).status).toBe(200);
    expect((await signInWith("2027.1.0", { deviceType })).status).toBe(200);
  });

  it("signs in to a v1 account", async () => {
    await register(v1Registration);

    expect((await signInWith("2026.7.0")).status).toBe(200);
  });

  it.each(["", "nonsense", "2026"])("is not told from the version '%s'", async (version) => {
    await register();

    expect((await signInWith(version)).status).toBe(200);
  });

  it("is not told from a request without a version", async () => {
    await register();

    expect((await askForTokens(passwordForm)).status).toBe(200);
  });

  it("learns nothing about the account from a wrong password", async () => {
    await register();

    const response = await signInWith("2026.7.0", { password: "d3Jvbmc=" });

    expect(response.status).toBe(400);
    expect(await response.clone().json()).toMatchObject({ error: "" });
    expect(await messageOf(response)).toBe(WRONG_PASSWORD);
  });
});

it.each([
  ["missing", undefined],
  ["empty", ""],
  ["too short", "x".repeat(31)],
])("fails when the server secret is %s, and says so in the console", async (_, AUTH_SECRET) => {
  await register();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    const response = await sendAndSettle(
      "/identity/connect/token",
      { method: "POST", body: new URLSearchParams(passwordForm) },
      { AUTH_SECRET },
    );

    expect(response.status).toBe(500);
    expect(await messageOf(response)).toBe("Internal server error");
    expect(String(log.mock.calls[0]?.[1])).toContain("AUTH_SECRET");
  } finally {
    log.mockRestore();
  }
});

describe("the server's hash of the password", () => {
  const hashOf = (salt: Buffer, iterations: number) =>
    pbkdf2Sync(CLIENT_HASH, salt, iterations, 32, "sha512").toString("base64");

  // Only the database can hold a hash made by an older version of the server.
  const storeOldHash = async () => {
    const salt = Buffer.alloc(16, 7);
    await env.DB.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, password_hash_iterations = 5000",
    )
      .bind(hashOf(salt, 5000), salt.toString("base64"))
      .run();
  };
  const storedHash = () =>
    env.DB.prepare(
      "SELECT password_hash AS hash, password_salt AS salt, password_hash_algorithm AS algorithm, password_hash_iterations AS iterations FROM users",
    ).first<{ hash: string; salt: string; algorithm: string; iterations: number }>();

  it("is made anew with the current parameters at a sign-in when it has older ones", async () => {
    await register();
    await storeOldHash();

    await signIn();

    const stored = await storedHash();
    expect(stored).toMatchObject({ algorithm: "PBKDF2-SHA512", iterations: 100_000 });
    const salt = Buffer.from(stored?.salt ?? "", "base64");
    expect(salt).not.toEqual(Buffer.alloc(16, 7));
    expect(stored?.hash).toBe(hashOf(salt, 100_000));
    await signIn();
  });

  it("stays as it is after a wrong password", async () => {
    await register();
    await storeOldHash();
    const before = await storedHash();

    const response = await askForTokens({ ...passwordForm, password: "d3Jvbmc=" });

    expect(response.status).toBe(400);
    expect(await storedHash()).toEqual(before);
  });

  it("stays as it is when its parameters are the current ones", async () => {
    await register();
    const before = await storedHash();

    await signIn();

    expect(await storedHash()).toEqual(before);
  });
});
