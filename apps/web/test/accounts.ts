import { expect } from "vitest";
import { sendAndSettle } from "./send";

// The requests have the shape that the official clients send: the Bitwarden SDK of the extension, the
// desktop app and the web (v2 accounts), and the phones (v1 accounts). The ciphertext is made up.

export const EMAIL = "alice@example.com";
export const CLIENT_HASH = "Y2xpZW50LXNpZGUtaGFzaA==";

export const kdf = { kdfType: 0, iterations: 600_000 };

/** The email goes as typed, and the salt as the clients make it from the email. */
export const v2Registration = (emailVerificationToken: string, email = EMAIL) => ({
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

/** What a phone sends: a v1 account, with the names in the mixed case of the Android app. */
export const v1Registration = (emailVerificationToken: string) => ({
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

export const toPascalCase = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name.replace(/^./, (letter) => letter.toUpperCase()),
      toPascalCase(field),
    ]),
  );
};

export const messageOf = async (response: Response) => {
  const body = await response.json<{ message: string; validationErrors: unknown }>();
  // Clients show the first of the validation errors rather than the message.
  expect(body).toMatchObject({
    validationErrors: { "": [body.message] },
    errorModel: { message: body.message, object: "error" },
    object: "error",
  });
  return body.message;
};

/** Registers an account through the protocol. `change` replaces fields of the last request. */
export const register = async (
  registration: (token: string) => { email: string } = v2Registration,
  change: object = {},
) => {
  const send = (step: string, body: object) =>
    sendAndSettle(
      `/identity/accounts/register/${step}`,
      { method: "POST", body: JSON.stringify(body) },
      { REGISTRATION: "open" },
    );
  const { email } = registration("");
  const started = await send("send-verification-email", { email, name: "Алиса 🦊" });
  const finished = await send("finish", { ...registration(await started.text()), ...change });
  expect(finished.status).toBe(200);
};
