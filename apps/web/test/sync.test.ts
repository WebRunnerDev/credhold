import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revokeAllSessions } from "../src/server/sessions";
import { messageOf, register, toPascalCase, v1Registration } from "./accounts";
import { callApi, claimsOf, signIn } from "./sign-in";

const START = Date.parse("2027-01-10T12:00:00Z");
const MINUTE = 60_000;

const read = async (path: string, sessionToken: string) => {
  const response = await callApi(path, sessionToken);
  expect(response.status).toBe(200);
  return response.json<Record<string, unknown>>();
};

/** What Vaultwarden 1.38.0 answers for the same accounts (src/db/models/user.rs). */
const V2_KEYS = {
  publicKeyEncryptionKeyPair: {
    wrappedPrivateKey: "wrapped-private-key",
    publicKey: "public-key",
    signedPublicKey: "signed-public-key",
    object: "publicKeyEncryptionKeyPair",
  },
  signatureKeyPair: {
    signatureAlgorithm: "mldsa44",
    wrappedSigningKey: "wrapped-signing-key",
    verifyingKey: "verifying-key",
    object: "signatureKeyPair",
  },
  securityState: { securityState: "security-state", securityVersion: 2 },
  object: "privateKeys",
};

const V1_KEYS = {
  publicKeyEncryptionKeyPair: {
    wrappedPrivateKey: "wrapped-private-key",
    publicKey: "public-key",
    signedPublicKey: null,
    object: "publicKeyEncryptionKeyPair",
  },
  signatureKeyPair: null,
  securityState: null,
  object: "privateKeys",
};

const profileOf = (sessionToken: string) => ({
  _status: 0,
  id: claimsOf(sessionToken).sub,
  name: "Алиса 🦊",
  email: "alice@example.com",
  emailVerified: true,
  premium: true,
  premiumFromOrganization: false,
  culture: "en-US",
  twoFactorEnabled: false,
  key: "wrapped-user-key",
  privateKey: "wrapped-private-key",
  accountKeys: expect.objectContaining(V2_KEYS),
  // Clients sign out when it is not the one in the session token.
  securityStamp: claimsOf(sessionToken).sstamp,
  organizations: [],
  organizationsNew: [],
  providers: [],
  providerOrganizations: [],
  forcePasswordReset: false,
  avatarColor: null,
  usesKeyConnector: false,
  creationDate: "2027-01-10T12:00:00.000Z",
  object: "profile",
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sync", () => {
  it("gives the whole vault in one answer, with nothing in it yet", async () => {
    await register();
    const { access_token } = await signIn();

    expect(await read("/api/sync", access_token)).toEqual({
      profile: profileOf(access_token),
      folders: [],
      collections: [],
      policies: [],
      policiesNew: [],
      ciphers: [],
      domains: await read("/api/settings/domains", access_token),
      sends: [],
      userDecryption: {
        hasMasterPassword: true,
        masterPasswordUnlock: {
          kdf: { kdfType: 0, iterations: 600_000, memory: null, parallelism: null },
          salt: "alice@example.com",
          masterKeyWrappedUserKey: "wrapped-user-key",
          masterKeyEncryptedUserKey: "wrapped-user-key",
          containedKeyId: "5236cc3bb8b0878ad972f6897581402c",
        },
        userKeyId: "5236cc3bb8b0878ad972f6897581402c",
        object: "userDecryptionOptions",
      },
      object: "sync",
    });
  });

  it("gives the keys of a v1 account", async () => {
    await register(v1Registration);
    const { access_token } = await signIn();

    const { profile, userDecryption } = await read("/api/sync", access_token);

    expect(profile).toMatchObject({ privateKey: "wrapped-private-key", accountKeys: V1_KEYS });
    // Without the id the client reports its own.
    expect(userDecryption).not.toHaveProperty("userKeyId");
  });

  it("leaves the domains out for a client that does not fill forms in", async () => {
    await register();
    const { access_token } = await signIn();

    const answer = await read("/api/sync?excludeDomains=true", access_token);

    expect(answer.domains).toBeNull();
  });
});

it("tells which domains share their logins", async () => {
  await register();

  const answer = await read("/api/settings/domains", (await signIn()).access_token);

  expect(answer).toMatchObject({ equivalentDomains: [], object: "domains" });
  expect(answer.globalEquivalentDomains).toContainEqual({
    type: 1,
    domains: ["apple.com", "icloud.com"],
    excluded: false,
  });
});

describe("the revision date", () => {
  const revision = (sessionToken: string) => read("/api/accounts/revision-date", sessionToken);

  it("is that of the registration, and stays while nothing changes", async () => {
    await register();
    vi.setSystemTime(START + MINUTE);

    const { access_token } = await signIn();
    await read("/api/sync", access_token);

    expect(await revision(access_token)).toBe(START);
  });

  it("moves when the name changes", async () => {
    await register();
    const { access_token } = await signIn();
    vi.setSystemTime(START + MINUTE);

    await callApi("/api/accounts/profile", access_token, { name: "Alice" }, "PUT");

    expect(await revision(access_token)).toBe(START + MINUTE);
  });

  it("moves when the server learns the id of the user key", async () => {
    await register(v1Registration);
    const { access_token } = await signIn();
    vi.setSystemTime(START + MINUTE);

    const userKeyId = "0123456789abcdef0123456789abcdef";
    await callApi("/api/accounts/key-management/user-key-id", access_token, { userKeyId });

    expect(await revision(access_token)).toBe(START + MINUTE);
  });

  it("moves when all sessions are revoked, as a client sees once it signs in again", async () => {
    await register();
    const { access_token } = await signIn();
    vi.setSystemTime(START + MINUTE);

    await revokeAllSessions(env.DB, claimsOf(access_token).sub);

    vi.setSystemTime(START + 2 * MINUTE);
    expect(await revision((await signIn()).access_token)).toBe(START + MINUTE);
  });
});

describe("the profile", () => {
  it("is read", async () => {
    await register();
    const { access_token } = await signIn();

    expect(await read("/api/accounts/profile", access_token)).toEqual(profileOf(access_token));
  });

  it("has the email for a name when there is none", async () => {
    await register();
    await env.DB.exec("UPDATE users SET name = NULL");

    const profile = await read("/api/accounts/profile", (await signIn()).access_token);

    expect(profile.name).toBe("alice@example.com");
  });

  // As in libs/common/src/auth/models/request/update-profile.request.ts of bitwarden/clients.
  const change = { name: "Alice 🦊", culture: "en-US" };

  it.each([
    ["PUT", "camelCase", change],
    ["POST", "PascalCase", toPascalCase(change) as object],
  ])("gets another name by %s in %s", async (method, _, body) => {
    await register();
    const { access_token } = await signIn();

    const response = await callApi("/api/accounts/profile", access_token, body, method);

    const changed = { ...profileOf(access_token), name: "Alice 🦊" };
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(changed);
    expect((await read("/api/sync", access_token)).profile).toEqual(changed);
  });

  it.each([{ name: "a".repeat(51) }, { name: null }, {}])("refuses %j", async (body) => {
    await register();
    const { access_token } = await signIn();

    const response = await callApi("/api/accounts/profile", access_token, body, "PUT");

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain("name");
    expect(await read("/api/accounts/profile", access_token)).toMatchObject({ name: "Алиса 🦊" });
  });
});

it.each([
  ["v2", undefined, V2_KEYS],
  ["v1", v1Registration, V1_KEYS],
])("gives the keys of a %s account", async (_, registration, accountKeys) => {
  await register(registration);

  expect(await read("/api/accounts/keys", (await signIn()).access_token)).toEqual({
    key: "wrapped-user-key",
    publicKey: "public-key",
    privateKey: "wrapped-private-key",
    accountKeys: expect.objectContaining(accountKeys),
    object: "keys",
  });
});
