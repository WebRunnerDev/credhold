// THROWAWAY: answers the sign-in and sync of the official clients for one public account, to learn
// which requests they make. The first ticket that adds real sign-in deletes this folder, its two
// lines in app.ts, STUB_ACCOUNT in environments/staging.json and the two mentions of the stub in
// README.md: in "Status" and at the end of "Deployment".
//
// The shapes of the answers follow Vaultwarden 1.38.0 (src/api/identity.rs, src/api/core/,
// src/api/user_decryption.rs, src/db/models/), https://github.com/dani-garcia/vaultwarden,
// licensed under AGPL-3.0.
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { account } from "./account";

declare global {
  interface Env {
    /** "true" turns the stub on. Set only for staging. */
    STUB_ACCOUNT?: string;
  }
}

/** The version of the Bitwarden server that clients are told they talk to, not of our deployment. */
const BITWARDEN_SERVER_VERSION = "2026.6.0";
const TOKEN_LIFETIME_S = 2 * 60 * 60;
const REFRESH_TOKEN = "stub-refresh-token";
const SCOPE = "api offline_access";

export const stub = new Hono<{ Bindings: Env }>();

/** With the stub off, every path here is an unknown path. */
const whenOn = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (c.env.STUB_ACCOUNT !== "true") return c.notFound();
  await next();
});

// The token is not checked, only that there is one: everything behind it is public anyway.
const signedIn = createMiddleware(async (c, next) => {
  if (!c.req.header("Authorization")?.startsWith("Bearer ")) {
    return c.json(errorBody("Unauthorized"), 401);
  }
  await next();
});

const errorBody = (message: string) => ({
  message,
  validationErrors: { "": [message] },
  errorModel: { message, object: "error" },
  error: "",
  error_description: "",
  exceptionMessage: null,
  exceptionStackTrace: null,
  innerExceptionMessage: null,
  object: "error",
});

const kdf = {
  kdfType: account.kdf.type,
  iterations: account.kdf.iterations,
  memory: account.kdf.memory,
  parallelism: account.kdf.parallelism,
};

const accountKeys = {
  publicKeyEncryptionKeyPair: {
    wrappedPrivateKey: account.privateKey,
    publicKey: account.publicKey,
    signedPublicKey: account.signedPublicKey,
    object: "publicKeyEncryptionKeyPair",
  },
  securityState: {
    securityState: account.securityState,
    securityVersion: account.securityVersion,
  },
  signatureKeyPair: {
    wrappedSigningKey: account.signingKey,
    verifyingKey: account.verifyingKey,
    object: "signatureKeyPair",
  },
  object: "privateKeys",
};

const userDecryption = {
  hasMasterPassword: true,
  masterPasswordUnlock: {
    kdf,
    masterKeyEncryptedUserKey: account.userKey,
    masterKeyWrappedUserKey: account.userKey,
    salt: account.email,
    containedKeyId: account.userKeyId,
  },
  // Without it a client reports the id of its key to a path we do not have, and sign-in fails.
  userKeyId: account.userKeyId,
  object: "userDecryptionOptions",
};

const profile = {
  _status: 0,
  accountKeys,
  id: account.id,
  name: "Stub account",
  email: account.email,
  emailVerified: true,
  premium: true,
  premiumFromOrganization: false,
  culture: "en-US",
  twoFactorEnabled: false,
  key: account.userKey,
  privateKey: account.privateKey,
  securityStamp: "stub",
  organizations: [],
  organizationsNew: [],
  providers: [],
  providerOrganizations: [],
  forcePasswordReset: false,
  avatarColor: null,
  usesKeyConnector: false,
  creationDate: "2024-01-08T00:00:00Z",
  object: "profile",
};

const ciphers = account.ciphers.map((cipher) => ({
  ...cipher,
  type: 1,
  // The content is encrypted as a whole, in `data`; the separate fields are null then.
  ...{ name: null, notes: null, fields: null, passwordHistory: null },
  ...{ login: null, secureNote: null, card: null, identity: null, sshKey: null },
  ...{ bankAccount: null, driversLicense: null, passport: null },
  organizationId: null,
  organizationUseTotp: true,
  collectionIds: [],
  folderId: null,
  favorite: false,
  reprompt: 0,
  edit: true,
  viewPassword: true,
  permissions: { delete: true, restore: true },
  archivedDate: null,
  deletedDate: null,
  object: "cipherDetails",
}));

const folders = account.folders.map((folder) => ({ ...folder, object: "folder" }));
const sends = account.sends.map((send) => ({
  ...send,
  // The bytes of the id, as in the link to the Send.
  accessId: Buffer.from(send.id.replaceAll("-", ""), "hex").toString("base64url"),
  object: "send",
}));

const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Clients read the account and the expiry out of the token, so it has to look like a real one. */
function tokens(issuer: string, clientId: string) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    nbf: now,
    exp: now + TOKEN_LIFETIME_S,
    iss: `${issuer}|login`,
    sub: account.id,
    premium: true,
    name: profile.name,
    email: account.email,
    email_verified: true,
    sstamp: profile.securityStamp,
    client_id: clientId,
    scope: SCOPE.split(" "),
    amr: ["Application"],
  };
  return {
    access_token: `${base64Url({ typ: "JWT", alg: "none" })}.${base64Url(claims)}.stub`,
    expires_in: TOKEN_LIFETIME_S,
    token_type: "Bearer",
    refresh_token: REFRESH_TOKEN,
    scope: SCOPE,
  };
}

stub.get("/api/now", whenOn, (c) => c.json(new Date().toISOString()));
stub.get("/api/version", whenOn, (c) => c.json(BITWARDEN_SERVER_VERSION));

stub.get("/api/config", whenOn, (c) => {
  const { origin } = new URL(c.req.url);
  return c.json({
    version: BITWARDEN_SERVER_VERSION,
    gitHash: null,
    server: { name: "Credhold", url: "https://github.com/WebRunnerDev/credhold" },
    settings: { disableUserRegistration: true, suppressOnboardingInterstitials: false },
    environment: {
      vault: origin,
      api: `${origin}/api`,
      identity: `${origin}/identity`,
      notifications: `${origin}/notifications`,
      sso: "",
      cloudRegion: null,
      fillAssistRules: null,
    },
    push: { pushTechnology: 0, vapidPublicKey: null },
    featureStates: {},
    communication: null,
    object: "config",
  });
});

// The same answer for every email, so the body is not even read.
stub.on(
  "POST",
  ["/identity/accounts/prelogin", "/identity/accounts/prelogin/password"],
  whenOn,
  (c) =>
    c.json({
      kdf: kdf.kdfType,
      kdfIterations: kdf.iterations,
      kdfMemory: kdf.memory,
      kdfParallelism: kdf.parallelism,
      kdfSettings: kdf,
      salt: null,
    }),
);

stub.post("/identity/connect/token", whenOn, async (c) => {
  // Vaultwarden takes the names in any letter case, with or without the underscores.
  const form = new Map(
    [...(await c.req.formData().catch(() => new FormData()))].map(([name, value]) => [
      name.toLowerCase().replaceAll("_", ""),
      String(value),
    ]),
  );
  const { origin } = new URL(c.req.url);
  const clientId = form.get("clientid") ?? "";

  switch (form.get("granttype")) {
    case "refresh_token":
      if (form.get("refreshtoken") !== REFRESH_TOKEN) {
        return c.json({ error: "invalid_grant" }, 400);
      }
      return c.json(tokens(origin, clientId));

    case "password":
      if (
        form.get("username")?.trim().toLowerCase() !== account.email ||
        form.get("password") !== account.masterPasswordHash
      ) {
        return c.json(errorBody("Username or password is incorrect. Try again"), 400);
      }
      return c.json({
        ...tokens(origin, clientId),
        Key: account.userKey,
        PrivateKey: account.privateKey,
        Kdf: kdf.kdfType,
        KdfIterations: kdf.iterations,
        KdfMemory: kdf.memory,
        KdfParallelism: kdf.parallelism,
        ForcePasswordReset: false,
        MasterPasswordPolicy: { Object: "masterPasswordPolicy" },
        AccountKeys: accountKeys,
        UserDecryptionOptions: userDecryption,
      });

    default:
      return c.json(errorBody("Invalid type"), 400);
  }
});

stub.get("/api/devices/knowndevice", whenOn, (c) => c.json(false));

stub.get("/api/accounts/revision-date", whenOn, signedIn, (c) =>
  c.json(Date.parse(account.ciphers[0]?.revisionDate ?? "")),
);

stub.get("/api/sync", whenOn, signedIn, (c) =>
  c.json({
    profile,
    folders,
    collections: [],
    policies: [],
    policiesNew: [],
    ciphers,
    domains:
      c.req.query("excludeDomains") === "true"
        ? null
        : { equivalentDomains: [], globalEquivalentDomains: [], object: "domains" },
    sends,
    userDecryption,
    object: "sync",
  }),
);
