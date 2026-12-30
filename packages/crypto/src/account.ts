import type {
  EncryptionSettingsError,
  EncString,
  InitUserCryptoRequest,
  KeyId,
  Kdf as SdkKdf,
  SignedPublicKey,
  SignedSecurityState,
  UserId,
  UserMasterPasswordRegistrationResponse,
  WasmStateBridge,
  WrappedAccountCryptographicState,
} from "@bitwarden/sdk-internal";
import { captureRequest, madeUpServer } from "./captured-request";
import { UnreadableDataError, WrongMasterPasswordError } from "./errors";
import {
  decryptFolder,
  decryptRecord,
  type EncryptOptions,
  encryptFolder,
  encryptRecord,
  findByKey,
} from "./record";
import type { EncryptedFolder, EncryptedRecord, Folder, VaultRecord } from "./record-shape";
import type { Client, Sdk } from "./sdk";
import { openText, sealText } from "./sealed-text";

export const KdfType = { Pbkdf2: 0, Argon2id: 1 } as const;

/** How the master password is turned into a key, as in the Bitwarden protocol. */
export interface Kdf {
  kdfType: (typeof KdfType)[keyof typeof KdfType];
  iterations: number;
  /** In MiB. Argon2id only. */
  memory?: number | null;
  /** Argon2id only. */
  parallelism?: number | null;
}

/** What our clients give new accounts; the SDK picks the same for Bitwarden's own cloud. */
export const NEW_ACCOUNT_KDF: Kdf = {
  kdfType: KdfType.Argon2id,
  iterations: 6,
  memory: 32,
  parallelism: 4,
};

/** Proves to the server that the user knows the master password. */
export interface MasterPasswordAuthentication {
  kdf: Kdf;
  salt: string;
  masterPasswordAuthenticationHash: string;
}

/** The user key, wrapped with the master password. */
export interface MasterPasswordUnlock {
  kdf: Kdf;
  salt: string;
  masterKeyWrappedUserKey: string;
  containedKeyId?: string | null;
}

/** The account's private keys, wrapped with the user key, and what belongs to them. */
export interface AccountKeys {
  publicKeyEncryptionKeyPair: {
    wrappedPrivateKey: string;
    publicKey?: string | null;
    /** v2 accounts only, like the two objects below. */
    signedPublicKey?: string | null;
  };
  signatureKeyPair?: { wrappedSigningKey: string; verifyingKey?: string | null } | null;
  securityState?: { securityState: string; securityVersion?: number } | null;
}

/**
 * The registration request of the protocol (`POST /identity/accounts/register/finish`). The client
 * adds what is not cryptography, such as a password hint.
 */
export interface Registration {
  email: string;
  masterPasswordAuthentication: MasterPasswordAuthentication;
  masterPasswordUnlock: MasterPasswordUnlock;
  accountKeys: AccountKeys;
}

/** The request of the protocol that changes the KDF (`POST /api/accounts/kdf`). */
export interface KdfChange {
  /** The password hash under the current KDF. */
  masterPasswordHash: string;
  authenticationData: MasterPasswordAuthentication;
  unlockData: MasterPasswordUnlock;
}

export interface AccountToOpen {
  userId: string;
  masterPassword: string;
  masterPasswordUnlock: MasterPasswordUnlock;
  accountKeys: AccountKeys;
}

export interface KdfChangeOptions {
  masterPassword: string;
  /** The KDF and salt the server has now. */
  current: { kdf: Kdf; salt: string };
  kdf: Kdf;
}

/** A client of the SDK that is signed in to nothing and reaches no server. */
export function newClient(sdk: Sdk) {
  const server = madeUpServer();
  const client = new sdk.PasswordManagerClient(
    { get_access_token: async () => undefined },
    { apiUrl: server, identityUrl: server },
    new sdk.ManagedSettingsClient(),
  );
  return { client, server };
}

function toSdkKdf({ kdfType, iterations, memory, parallelism }: Kdf): SdkKdf {
  if (kdfType === KdfType.Pbkdf2) return { pBKDF2: { iterations } };
  if (kdfType !== KdfType.Argon2id || !memory || !parallelism) throw new Error("Invalid KDF");
  return { argon2id: { iterations, memory, parallelism } };
}

function toSdkState(keys: AccountKeys): WrappedAccountCryptographicState {
  const { wrappedPrivateKey, signedPublicKey } = keys.publicKeyEncryptionKeyPair;
  const { signatureKeyPair, securityState } = keys;
  if (!signedPublicKey && !signatureKeyPair && !securityState) {
    return { V1: { private_key: wrappedPrivateKey as EncString } };
  }
  if (!signedPublicKey || !signatureKeyPair || !securityState) {
    throw new UnreadableDataError("The keys of the v2 account are incomplete");
  }
  return {
    V2: {
      private_key: wrappedPrivateKey as EncString,
      signed_public_key: signedPublicKey as SignedPublicKey,
      signing_key: signatureKeyPair.wrappedSigningKey as EncString,
      security_state: securityState.securityState as SignedSecurityState,
    },
  };
}

/** The salt of the accounts our clients create, as in the official ones. */
const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Creates the keys of a new v2 account. Nothing is sent: the client registers with the result. */
export async function createAccount(
  sdk: Sdk,
  { email, masterPassword }: { email: string; masterPassword: string },
): Promise<Registration> {
  const salt = normalizeEmail(email);
  const { client, server } = newClient(sdk);
  let created: UserMasterPasswordRegistrationResponse | undefined;
  const body = await captureRequest(server, async () => {
    created = await client
      .auth()
      .registration()
      .post_keys_for_user_password_registration({
        email: salt,
        salt,
        master_password: masterPassword,
        ...NO_REGISTRATION_OPTIONS,
      });
  });
  if (!created) throw new Error("The SDK did not finish creating the account");
  const registration: Registration = JSON.parse(body);

  // The SDK gives an account on any server but Bitwarden's own PBKDF2 and takes no other choice. The
  // account is not registered yet, so we change its KDF here and register the outcome.
  const account = await OpenedAccount.open(sdk, {
    // The SDK wants an id, and the server has not given one yet. Nothing we keep depends on it.
    userId: crypto.randomUUID() as unknown as UserId,
    email: salt,
    kdfParams: created.master_password_unlock.kdf,
    accountCryptographicState: created.account_cryptographic_state,
    method: { decryptedKey: { decrypted_user_key: created.user_key } },
  });
  try {
    const change = await account.changeKdf({
      masterPassword,
      current: registration.masterPasswordUnlock,
      kdf: NEW_ACCOUNT_KDF,
    });
    return {
      ...registration,
      masterPasswordAuthentication: change.authenticationData,
      masterPasswordUnlock: change.unlockData,
    };
  } finally {
    await account.lock();
  }
}

const NO_REGISTRATION_OPTIONS = {
  master_password_hint: undefined,
  email_verification_token: undefined,
  sales_assisted_token: undefined,
  organization_user_id: undefined,
  org_invite_token: undefined,
  org_sponsored_free_family_plan_token: undefined,
  accept_emergency_access_invite_token: undefined,
  accept_emergency_access_id: undefined,
  provider_invite_token: undefined,
  provider_user_id: undefined,
  open_org_invite: undefined,
};

/** The hash that proves the master password to the server, at sign-in and to confirm an action. */
export async function hashMasterPassword(
  sdk: Sdk,
  { masterPassword, kdf, salt }: { masterPassword: string; kdf: Kdf; salt: string },
): Promise<string> {
  const { client, server } = newClient(sdk);
  // Of the SDK's functions only the sign-in computes this hash without an open account.
  const body = await captureRequest(server, () =>
    client
      .auth()
      .login()
      .login_via_password({
        loginRequest: {
          clientId: "",
          device: {
            deviceType: "SDK",
            deviceIdentifier: "",
            deviceName: "",
            devicePushToken: undefined,
          },
        },
        email: salt,
        password: masterPassword,
        preloginResponse: { kdf: toSdkKdf(kdf), salt },
      }),
  );
  const hash = new URLSearchParams(body).get("password");
  if (!hash) throw new Error("The SDK sent no password hash");
  return hash;
}

export function openAccount(sdk: Sdk, account: AccountToOpen): Promise<OpenAccount> {
  const { userId, masterPassword, masterPasswordUnlock, accountKeys } = account;
  const { salt, masterKeyWrappedUserKey, containedKeyId } = masterPasswordUnlock;
  const kdf = toSdkKdf(masterPasswordUnlock.kdf);
  return OpenedAccount.open(sdk, {
    userId: userId as unknown as UserId,
    // The SDK uses it only as the salt.
    email: salt,
    kdfParams: kdf,
    accountCryptographicState: toSdkState(accountKeys),
    method: {
      masterPasswordUnlock: {
        password: masterPassword,
        master_password_unlock: {
          kdf,
          salt,
          masterKeyWrappedUserKey: masterKeyWrappedUserKey as EncString,
          containedKeyId: (containedKeyId ?? undefined) as KeyId | undefined,
        },
      },
    },
  });
}

/** An account opened with its master password. The keys stay inside until `lock`. */
export type OpenAccount = OpenedAccount;

class OpenedAccount {
  readonly #sdk: Sdk;
  readonly #server: string;
  #client: Client | undefined;

  private constructor(sdk: Sdk, client: Client, server: string) {
    this.#sdk = sdk;
    this.#client = client;
    this.#server = server;
  }

  static async open(sdk: Sdk, request: InitUserCryptoRequest): Promise<OpenedAccount> {
    const { client, server } = newClient(sdk);
    // Without this flag the SDK leaves a damaged field of a record out and reports success.
    await client.platform().load_flags(new Map([["strict-cipher-decryption", true]]));
    try {
      await client.crypto().initialize_user_crypto(request);
    } catch (error) {
      throw isWrongKey(error)
        ? new WrongMasterPasswordError("Wrong master password", { cause: error })
        : new UnreadableDataError("The account keys cannot be read", { cause: error });
    }
    return new OpenedAccount(sdk, client, server);
  }

  /** Decrypts a record of the personal vault. Throws `UnreadableDataError` if any of it is damaged. */
  decryptRecord(record: EncryptedRecord): Promise<VaultRecord> {
    return decryptRecord(this.#openSdk(), record);
  }

  /** Encrypts a new or edited record of the personal vault, in the format of the account's version. */
  encryptRecord(record: VaultRecord, options?: EncryptOptions): Promise<EncryptedRecord> {
    return encryptRecord(this.#openSdk(), record, options);
  }

  /** Finds a record that was encrypted with one of these wrapped keys, also if it was edited since. */
  findByKey(records: EncryptedRecord[], wrappedKeys: string[]) {
    return findByKey(this.#openSdk(), records, wrappedKeys);
  }

  async decryptFolder(folder: EncryptedFolder): Promise<Folder> {
    return decryptFolder(this.#openSdk(), folder);
  }

  async encryptFolder(folder: Folder): Promise<EncryptedFolder> {
    return encryptFolder(this.#openSdk(), folder);
  }

  /**
   * Encrypts a text that is not empty with the user key, and does it before it returns: a page that is
   * being locked can keep what the user was writing. For the memory of the page, not for the server.
   */
  sealText(text: string): string {
    return sealText(this.#unlocked(), text);
  }

  /** The reverse of `sealText`. Throws `UnreadableDataError` if another key has sealed the text. */
  openText(sealed: string): string {
    return openText(this.#unlocked(), sealed);
  }

  /**
   * Prepares a change of the KDF. It takes effect when the server accepts the result; the server also
   * checks the master password, which this does not.
   */
  async changeKdf({ masterPassword, current, kdf }: KdfChangeOptions): Promise<KdfChange> {
    const client = this.#unlocked();
    const unlock = { kdf: toSdkKdf(current.kdf), salt: current.salt, masterKeyWrappedUserKey: "" };
    // The SDK asks its host for the current settings, of which it uses the KDF and the salt, and then
    // hands over the new ones to store. Storing them is up to our client, once the server agrees.
    const bridge = new Proxy({} as WasmStateBridge, {
      get: (_, method) => async () => (method === "get_masterpassword_unlock_data" ? unlock : null),
    });
    client.km_state_bridge().register_bridge_impl(bridge);
    const body = await captureRequest(this.#server, () =>
      client.user_crypto_management().change_kdf(masterPassword, toSdkKdf(kdf)),
    );
    return JSON.parse(body);
  }

  /** Wipes the keys. The account has to be opened again after it. */
  async lock(): Promise<void> {
    const client = this.#client;
    this.#client = undefined;
    await client?.unlock().lock();
  }

  #unlocked(): Client {
    if (!this.#client) throw new Error("The account is locked");
    return this.#client;
  }

  #openSdk() {
    return { sdk: this.#sdk, client: this.#unlocked() };
  }
}

/** Whether the SDK failed to unwrap the user key, as opposed to anything after or before that. */
function isWrongKey(error: unknown) {
  const { variant, message } = error as Partial<EncryptionSettingsError>;
  return variant === "Crypto" && message?.includes("decryption operation failed");
}
