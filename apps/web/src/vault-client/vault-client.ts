import type { Folder, OpenAccount, VaultRecord } from "@credhold/crypto";
import { VaultClientError, type VaultClientErrorCode } from "./errors";
import {
  type DeviceInfo,
  type EncryptedVault,
  NOT_ALLOWED,
  Refusal,
  Server,
  WRONG_CREDENTIALS,
} from "./server";
import { Session, type SessionStore } from "./session";

export interface VaultClientOptions {
  /** The origin of the server, such as `https://vault.example.com`. */
  serverUrl: string;
  store: SessionStore;
  device: DeviceInfo;
}

export interface Credentials {
  email: string;
  masterPassword: string;
}

export interface NewAccount extends Credentials {
  name?: string;
  masterPasswordHint?: string;
}

/** The decrypted vault. The client keeps no copy, so whoever holds it drops it at `lock`. */
export interface Vault {
  email: string;
  name: string;
  records: VaultRecord[];
  folders: Folder[];
  /** Records and folders that are damaged or too new for this client. They must not be saved over. */
  unreadableIds: string[];
}

/**
 * The part of our web that registers, signs in, unlocks and syncs, without any interface. It speaks
 * the Bitwarden protocol only (ADR 0006). The keys are in the memory of the instance alone.
 *
 * Every failure is a `VaultClientError`, except those of the store. A page has to load this inside
 * `createClientOnlyFn`, because it leads to the crypto package (ADR 0001).
 */
export class VaultClient {
  readonly #server: Server;
  readonly #store: SessionStore;
  readonly #device: DeviceInfo;
  #session: Session | undefined;
  #account: OpenAccount | undefined;
  /** Changes at every lock, so that work begun before it does not bring the keys back. */
  #period = {};

  constructor({ serverUrl, store, device }: VaultClientOptions) {
    this.#server = new Server(serverUrl);
    this.#store = store;
    this.#device = device;
  }

  get state(): "signed-out" | "locked" | "unlocked" {
    if (!this.#session) return "signed-out";
    return this.#account ? "unlocked" : "locked";
  }

  /** Creates a v2 account that opens with Argon2id. It does not sign in. */
  async register(account: NewAccount): Promise<void> {
    const { email, masterPassword, name, masterPasswordHint } = account;
    const emailVerificationToken = await this.#server
      .startRegistration(email, name)
      .catch(rename(NOT_ALLOWED, "email-not-allowed", "The email may not register here"));
    const { crypto } = await loadCrypto();
    const registration = await crypto.createAccount({ email, masterPassword });
    await this.#server
      .finishRegistration({ ...registration, emailVerificationToken, masterPasswordHint })
      .catch(rename(NOT_ALLOWED, "email-taken", "The email is registered already"));
  }

  /**
   * Begins a session on this device in place of the one it had, and opens the vault. If only the
   * second part fails, the session stays and the vault is locked.
   */
  async signIn({ email, masterPassword }: Credentials): Promise<Vault> {
    const period = await this.#startOver();
    const { crypto } = await loadCrypto();
    // The server does the same to it, and it is the salt.
    const address = email.trim().toLowerCase();
    const passwordHash = await crypto.hashMasterPassword({
      masterPassword,
      ...(await this.#server.prelogin(address)),
    });
    const tokens = await this.#server
      .signIn(address, passwordHash, this.#device)
      .catch(
        rename(WRONG_CREDENTIALS, "wrong-email-or-password", "The email or the password is wrong"),
      );
    this.#session = new Session(this.#server, this.#store, tokens);
    await this.#session.save();
    return this.#openVault(masterPassword, period);
  }

  /** Takes up the saved session, if there is one. The vault stays locked. */
  async restore(): Promise<boolean> {
    const tokens = await this.#store.load();
    if (!tokens) return false;
    await this.lock();
    this.#session = new Session(this.#server, this.#store, tokens);
    return true;
  }

  /** Opens the vault of the session. The wrapped keys come from the server every time. */
  async unlock(masterPassword: string): Promise<Vault> {
    return this.#openVault(masterPassword, await this.#startOver());
  }

  async sync(): Promise<Vault> {
    const account = this.#account;
    if (!account) throw this.#session ? locked() : signedOut();
    return this.#decrypt(account, await this.#sync());
  }

  /** Wipes the keys and stops the work that needs them. The session stays. */
  async lock(): Promise<void> {
    const account = this.#account;
    this.#account = undefined;
    this.#period = {};
    await account?.lock();
  }

  /** Locks, and returns the period that begins with it, even if another lock follows at once. */
  async #startOver(): Promise<object> {
    const locking = this.lock();
    const period = this.#period;
    await locking;
    return period;
  }

  async #openVault(masterPassword: string, period: object): Promise<Vault> {
    const encrypted = await this.#sync();
    const account = await this.#open(encrypted, masterPassword, period);
    return this.#decrypt(account, encrypted);
  }

  async #sync(): Promise<EncryptedVault> {
    const session = this.#session;
    if (!session) throw signedOut();
    try {
      return await session.sync();
    } catch (error) {
      const isOver = error instanceof VaultClientError && error.code === "signed-out";
      if (isOver && this.#session === session) {
        this.#session = undefined;
        await this.lock();
      }
      throw error;
    }
  }

  async #open(
    { profile, userDecryption }: EncryptedVault,
    masterPassword: string,
    period: object,
  ): Promise<OpenAccount> {
    const { crypto, WrongMasterPasswordError, UnreadableDataError } = await loadCrypto();
    const account = await crypto
      .openAccount({
        userId: profile.id,
        masterPassword,
        masterPasswordUnlock: userDecryption.masterPasswordUnlock,
        accountKeys: profile.accountKeys,
      })
      .catch((cause) => {
        if (cause instanceof WrongMasterPasswordError) {
          throw new VaultClientError("wrong-master-password", "Wrong master password", { cause });
        }
        if (cause instanceof UnreadableDataError) {
          throw new VaultClientError("unreadable-account", cause.message, { cause });
        }
        throw cause;
      });
    if (this.#period !== period) {
      await account.lock();
      throw locked();
    }
    this.#account = account;
    return account;
  }

  async #decrypt(account: OpenAccount, encrypted: EncryptedVault): Promise<Vault> {
    const { UnreadableDataError } = await loadCrypto();
    const unreadableIds: string[] = [];
    const decryptAll = async <Item extends { [field: string]: unknown }, Decrypted>(
      items: Item[],
      decrypt: (item: Item) => Promise<Decrypted>,
    ) => {
      const decrypted: Decrypted[] = [];
      for (const item of items) {
        if (this.#account !== account) throw locked();
        try {
          decrypted.push(await decrypt(item));
        } catch (error) {
          if (this.#account !== account) throw locked();
          if (!(error instanceof UnreadableDataError)) throw error;
          unreadableIds.push(String(item.id));
        }
      }
      return decrypted;
    };

    const records = await decryptAll(encrypted.ciphers, (record) => account.decryptRecord(record));
    const folders = await decryptAll(encrypted.folders, (folder) => account.decryptFolder(folder));
    if (this.#account !== account) throw locked();
    const { email, name } = encrypted.profile;
    return { email, name: name ?? email, records, folders, unreadableIds };
  }
}

/** The crypto package with its WASM, about 9 MB: loaded on the first use, and then kept. */
async function loadCrypto() {
  try {
    const { loadCrypto: load, ...errors } = await import("@credhold/crypto");
    return { ...errors, crypto: await load() };
  } catch (cause) {
    throw new VaultClientError("crypto-not-loaded", "The encryption could not be loaded", {
      cause,
    });
  }
}

const locked = () => new VaultClientError("locked", "The vault is locked");
const signedOut = () => new VaultClientError("signed-out", "Nobody is signed in");

/** Turns the refusal with this text into the error that it means here. */
const rename =
  (reason: string, code: VaultClientErrorCode, message: string) => (error: unknown) => {
    if (!(error instanceof Refusal) || error.reason !== reason) throw error;
    throw new VaultClientError(code, message, { cause: error });
  };
