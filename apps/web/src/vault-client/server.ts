import type { AccountKeys, EncryptedFolder, EncryptedRecord, Registration } from "@credhold/crypto";
import { z } from "zod";
import { VaultClientError, type VaultClientErrorCode } from "./errors";

// The requests of the Bitwarden protocol that the vault client makes (ADR 0006), as the official
// clients make them.

/** Our server's own: auth/attempt-limit.ts in packages/server/src. */
const TOO_MANY_ATTEMPTS = "too_many_attempts";

/** An answer of the server other than success. */
export class Refusal extends VaultClientError {
  constructor(
    readonly status: number,
    /** The text for the user, empty if the answer has none. */
    readonly reason: string,
    /** The code that clients act on, such as "invalid_grant". */
    readonly reasonCode: string,
  ) {
    // Without the code it comes from something in front of the server.
    const isTooMany = reasonCode === TOO_MANY_ATTEMPTS || status === 429;
    const code = isTooMany ? "too-many-attempts" : "server";
    super(code, `The server answered ${status}${reason && `: ${reason}`}`);
  }
}

// The protocol has no codes for these, only texts: auth/passwords.ts and
// accounts/registration.ts in packages/server/src.
export const WRONG_CREDENTIALS = "Username or password is incorrect. Try again";
export const NOT_ALLOWED = "Registration not allowed or user already exists";
// Nor for these: vault/records.ts and vault/content.ts.
export const OUT_OF_DATE =
  "The client copy of this cipher is out of date. Resync the client and try again.";
export const TOO_LARGE = "The record is too large to be stored";

/** Turns the refusal with this text into the error that it means here. */
export const rename =
  (reason: string, code: VaultClientErrorCode, message: string) => (error: unknown) => {
    if (!(error instanceof Refusal) || error.reason !== reason) throw error;
    throw new VaultClientError(code, message, { cause: error });
  };

/** The device as the user sees it in the list of devices. One identifier has one session. */
export interface DeviceInfo {
  identifier: string;
  name: string;
  /** A number of the DeviceType enum of the official clients. */
  type: number;
}

const refusal = z.object({
  message: z.string().catch(""),
  error: z.string().catch(""),
  /** The ways to give a second factor. Only a refusal that asks for one has them. */
  TwoFactorProviders2: z.unknown().optional(),
});

const kdf = z.object({
  kdfType: z.union([z.literal(0), z.literal(1)]),
  iterations: z.int(),
  memory: z.int().nullish(),
  parallelism: z.int().nullish(),
});

const preloginAnswer = z.object({ kdfSettings: kdf, salt: z.string().nullish() });

const tokensAnswer = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
});

const accountKeys = z.object({
  publicKeyEncryptionKeyPair: z.object({
    wrappedPrivateKey: z.string(),
    publicKey: z.string().nullish(),
    signedPublicKey: z.string().nullish(),
  }),
  signatureKeyPair: z
    .object({ wrappedSigningKey: z.string(), verifyingKey: z.string().nullish() })
    .nullish(),
  securityState: z
    .object({ securityState: z.string(), securityVersion: z.int().optional() })
    .nullish(),
}) satisfies z.ZodType<AccountKeys>;

const isObject = (value: unknown) => typeof value === "object" && value !== null;

const syncAnswer = z.object({
  profile: z.object({ id: z.string(), email: z.string(), name: z.string().nullish(), accountKeys }),
  // The crypto package reads them, and carries the fields that it does not know.
  ciphers: z.array(z.custom<EncryptedRecord>(isObject)),
  folders: z.array(z.custom<EncryptedFolder>(isObject)),
  userDecryption: z.object({
    masterPasswordUnlock: z.object({
      kdf,
      salt: z.string(),
      masterKeyWrappedUserKey: z.string(),
      containedKeyId: z.string().nullish(),
    }),
  }),
});

/** The encrypted vault, and the wrapped keys that open it. */
export type EncryptedVault = z.infer<typeof syncAnswer>;

/** `session_token` in our terms is `access_token` in the protocol. */
export interface Tokens {
  sessionToken: string;
  refreshToken: string;
}

const CLIENT_ID = "web";

export class Server {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  /** The first step of registration: the token that the last one wants. */
  startRegistration(email: string, name: string | undefined): Promise<string> {
    return this.#post("/identity/accounts/register/send-verification-email", z.string(), {
      email,
      name,
    });
  }

  async finishRegistration(
    registration: Registration & { emailVerificationToken: string; masterPasswordHint?: string },
  ): Promise<void> {
    await this.#post("/identity/accounts/register/finish", z.unknown(), registration);
  }

  async prelogin(email: string) {
    const path = "/identity/accounts/prelogin/password";
    const { kdfSettings, salt } = await this.#post(path, preloginAnswer, { email });
    return { kdf: kdfSettings, salt: salt ?? email };
  }

  signIn(email: string, passwordHash: string, device: DeviceInfo): Promise<Tokens> {
    return this.#askForTokens({
      grant_type: "password",
      scope: "api offline_access",
      username: email,
      password: passwordHash,
      deviceIdentifier: device.identifier,
      deviceName: device.name,
      deviceType: String(device.type),
    });
  }

  refresh(refreshToken: string): Promise<Tokens> {
    return this.#askForTokens({ grant_type: "refresh_token", refresh_token: refreshToken });
  }

  sync(sessionToken: string): Promise<EncryptedVault> {
    return this.#send("/api/sync?excludeDomains=true", syncAnswer, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
  }

  readRecord(sessionToken: string, id: string): Promise<EncryptedRecord> {
    return this.#send(
      `/api/ciphers/${encodeURIComponent(id)}`,
      z.custom<EncryptedRecord>(isObject),
      { headers: { Authorization: `Bearer ${sessionToken}` } },
    );
  }

  /** Creates a record, or replaces the one with its id. Returns it as the server has it now. */
  saveRecord(sessionToken: string, record: EncryptedRecord): Promise<EncryptedRecord> {
    const { id, revisionDate } = record;
    return this.#send(
      id ? `/api/ciphers/${encodeURIComponent(String(id))}` : "/api/ciphers",
      z.custom<EncryptedRecord>(isObject),
      {
        method: id ? "PUT" : "POST",
        headers: { Authorization: `Bearer ${sessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...record, lastKnownRevisionDate: revisionDate }),
      },
    );
  }

  /** Signs a device of the user out. Goes on when the page is closed right after. */
  async endSession(sessionToken: string, deviceIdentifier: string): Promise<void> {
    await this.#send(`/api/devices/${encodeURIComponent(deviceIdentifier)}`, z.unknown(), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${sessionToken}` },
      keepalive: true,
    });
  }

  async #askForTokens(form: Record<string, string>): Promise<Tokens> {
    const answer = await this.#send("/identity/connect/token", tokensAnswer, {
      method: "POST",
      body: new URLSearchParams({ ...form, client_id: CLIENT_ID }),
    });
    return { sessionToken: answer.access_token, refreshToken: answer.refresh_token };
  }

  #post<T>(path: string, schema: z.ZodType<T>, body: object): Promise<T> {
    return this.#send(path, schema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async #send<T>(path: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
    const headers = { Accept: "application/json", ...init.headers };
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.#url}${path}`, { ...init, headers });
      text = await response.text();
    } catch (cause) {
      throw new VaultClientError("network", "The server cannot be reached", { cause });
    }
    const body = parseJson(text);
    if (!response.ok) {
      const { message, error, TwoFactorProviders2 } = refusal
        .catch({ message: "", error: "", TwoFactorProviders2: undefined })
        .parse(body);
      if (TwoFactorProviders2) {
        throw new VaultClientError("second-factor-required", "The server asks for a code");
      }
      throw new Refusal(response.status, message, error);
    }
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    // Only the place: the answer itself may hold tokens.
    const place = parsed.error.issues[0]?.path.join(".") || "the body";
    throw new VaultClientError(
      "server",
      `Unexpected answer to ${path}: ${place} is not as expected`,
    );
  }
}

/** Nothing if it is not JSON, such as the page of a proxy. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
