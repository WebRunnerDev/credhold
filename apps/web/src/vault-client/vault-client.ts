import type {
  Folder,
  GeneratedPassword,
  OpenAccount,
  PasswordOptions,
  VaultRecord,
} from "@credhold/crypto";
import { VaultClientError, type VaultClientErrorCode } from "./errors";
import { isLongEnough, type PasswordVerdict, SUFFICIENT_SCORE } from "./new-password";
import { type AccountSource, loadCrypto, openAccount } from "./open-account";
import { withHistory } from "./password-history";
import {
  type DeviceInfo,
  type EncryptedVault,
  NOT_ALLOWED,
  OUT_OF_DATE,
  Refusal,
  Server,
  TOO_LARGE,
  WRONG_CREDENTIALS,
} from "./server";
import { type SavedSession, Session, type SessionStore } from "./session";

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
  /** Records that are damaged or too new for this client. They must not be saved over. */
  unreadableRecordIds: string[];
  /** The same of folders. */
  unreadableFolderIds: string[];
}

/**
 * The part of the Credhold client in the browser that registers, signs in, unlocks, syncs and
 * saves records, without any interface. It speaks the Bitwarden protocol only (ADR 0006). The keys are in the
 * memory of the instance alone.
 *
 * Failures are a `VaultClientError`, except those of the store and unexpected faults of the crypto
 * package, which pass through as they are. A page has to load this inside `createClientOnlyFn`,
 * because it leads to the crypto package (ADR 0001).
 */
export class VaultClient {
  readonly #server: Server;
  readonly #store: SessionStore;
  readonly #device: DeviceInfo;
  #session: Session | undefined;
  #account: OpenAccount | undefined;
  /** What `#account` was opened from: its keys, wrapped, as the server sent them. */
  #accountSource: AccountSource | undefined;
  /** Changes at every lock, so that work begun before it does not bring the keys back. */
  #period = {};
  /** The end of the last call that may change the session. The next one waits for it. */
  #lastTurn: Promise<unknown> = Promise.resolve();

  constructor({ serverUrl, store, device }: VaultClientOptions) {
    this.#server = new Server(serverUrl);
    this.#store = store;
    this.#device = device;
  }

  get state(): "signed-out" | "locked" | "unlocked" {
    if (!this.#session) return "signed-out";
    return this.#account ? "unlocked" : "locked";
  }

  /** Loads the encryption ahead of its first use, so that the user waits less for it. */
  async prepare(): Promise<void> {
    await loadCrypto();
  }

  /**
   * Whether a new master password will do. `register` does not ask: the page tells the user first.
   * The password goes nowhere, not even to our server.
   */
  async judgeNewPassword({ email, name, masterPassword }: NewAccount): Promise<PasswordVerdict> {
    if (!isLongEnough(masterPassword)) return "too-short";
    const { crypto } = await loadCrypto();
    const known = [email, name ?? ""].filter((text) => text.trim());
    const score = await crypto.scorePassword({ password: masterPassword, known });
    return score < SUFFICIENT_SCORE ? "easy-to-guess" : "good";
  }

  /**
   * Creates a v2 account that opens with Argon2id. It does not sign in. After the signal the last
   * request is not sent, so no account appears that the user no longer waits for.
   */
  async register(account: NewAccount, signal?: AbortSignal): Promise<void> {
    const { email, masterPassword, name, masterPasswordHint } = account;
    const emailVerificationToken = await this.#server
      .startRegistration(email, name)
      .catch(rename(NOT_ALLOWED, "email-not-allowed", "The email may not register here"));
    signal?.throwIfAborted();
    const { crypto } = await loadCrypto();
    const registration = await crypto.createAccount({ email, masterPassword });
    signal?.throwIfAborted();
    await this.#server
      .finishRegistration({ ...registration, emailVerificationToken, masterPasswordHint })
      .catch((cause) => {
        if (!(cause instanceof VaultClientError) || cause.code !== "network") throw cause;
        const message = "The server did not say whether it created the account";
        throw new VaultClientError("registration-unconfirmed", message, { cause });
      })
      .catch(rename(NOT_ALLOWED, "email-taken", "The email is registered already"));
  }

  /**
   * Begins a session on this device in place of the one it had, and opens the vault. If only the
   * second part fails, the session stays and the vault is locked.
   */
  signIn({ email, masterPassword }: Credentials): Promise<Vault> {
    return this.#startOver(async (period) => {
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
          rename(
            WRONG_CREDENTIALS,
            "wrong-email-or-password",
            "The email or the password is wrong",
          ),
        );
      // Even after a lock: the server has ended the session that the device had.
      this.#session = new Session(this.#server, this.#store, { email: address, ...tokens });
      await this.#session.save();
      return this.#openVault(masterPassword, period);
    });
  }

  /**
   * Takes up the saved session in place of the one there was, and leaves the vault locked. Returns
   * false if nothing is saved: nobody is signed in then. Give it the session if the store does not
   * have it any more.
   */
  restore(session?: SavedSession): Promise<boolean> {
    return this.#inTurn(async () => {
      const saved = session ?? (await this.#store.load());
      await this.#wipe();
      this.#session = saved ? new Session(this.#server, this.#store, saved) : undefined;
      return saved !== null;
    });
  }

  /** Whether the client has the session that the store has now. If not, call `restore`. */
  async isCurrent(): Promise<boolean> {
    return this.#session ? this.#session.isSaved() : (await this.#store.load()) === null;
  }

  /** Opens the vault of the session. The wrapped keys come from the server every time. */
  unlock(masterPassword: string): Promise<Vault> {
    return this.#startOver((period) => this.#openVault(masterPassword, period));
  }

  async sync(): Promise<Vault> {
    const account = this.#opened();
    return this.#decrypt(account, await this.#sync());
  }

  /**
   * Saves a new record, or an edited one in place of the original, and returns it as the server has it
   * now. Fails with "out-of-date" if the record has been changed since the original was read: then
   * nothing is overwritten. The original also tells what goes into the password history.
   *
   * After a lock a record that is not on its way yet is not sent. If the server has taken it by the
   * time of a lock, returns nothing.
   */
  async saveRecord(record: VaultRecord, original?: VaultRecord): Promise<VaultRecord | undefined> {
    const account = this.#opened();
    const isOpen = () => this.#account === account;
    const encrypted = await account
      .encryptRecord(original ? withHistory(record, original, new Date()) : record)
      .catch((error) => {
        throw isOpen() ? error : locked();
      });
    if (!isOpen()) throw locked();
    const saved = await this.#request((session) => session.saveRecord(encrypted))
      .catch(rename(OUT_OF_DATE, "out-of-date", "The record was changed on another device"))
      .catch(rename(TOO_LARGE, "record-too-large", "The record is too large"))
      .catch((cause) => {
        if (!(cause instanceof Refusal) || cause.status !== 404) throw cause;
        throw new VaultClientError("record-gone", "The record is not there any more", { cause });
      });
    if (!isOpen()) return undefined;
    return account.decryptRecord(saved).catch((error) => {
      if (isOpen()) throw error;
      return undefined;
    });
  }

  /** Makes a random password. Nobody has to be signed in. */
  async generatePassword(options: PasswordOptions): Promise<GeneratedPassword> {
    const { crypto } = await loadCrypto();
    return crypto.generatePassword(options);
  }

  /**
   * Encrypts what the user is writing right before a lock, without waiting for anything. It opens
   * again with `openDraft` in a vault of the same account.
   */
  sealDraft(text: string): string {
    return this.#opened().sealText(text);
  }

  openDraft(sealed: string): string {
    return this.#opened().openText(sealed);
  }

  /**
   * Checks the master password again while the vault is open, for what the user wants to guard from
   * somebody else at the same screen. It opens a second copy of the keys, and asks no server.
   */
  async confirm(masterPassword: string): Promise<void> {
    const account = this.#opened();
    const source = this.#accountSource;
    if (!source) throw locked();
    const copy = await openAccount(source, masterPassword);
    await copy.lock();
    if (this.#account !== account) throw locked();
  }

  /** Wipes the keys and stops the work that needs them. The session stays. */
  async lock(): Promise<void> {
    this.#period = {};
    await this.#wipe();
  }

  /**
   * Wipes the keys and the saved session at once, and then ends the session on the server. A failure
   * is only of the second part: nobody is signed in here any more.
   */
  async signOut(): Promise<void> {
    const session = this.#session;
    this.#session = undefined;
    await this.lock();
    await session?.end(this.#device.identifier);
  }

  async #wipe(): Promise<void> {
    const account = this.#account;
    this.#account = undefined;
    this.#accountSource = undefined;
    await account?.lock();
  }

  /**
   * Locks at once, which also keeps earlier calls from opening the vault, and does the work in its
   * turn. The work gets the period that begins here, even if another lock follows before it.
   */
  #startOver<T>(work: (period: object) => Promise<T>): Promise<T> {
    const locking = this.lock();
    const period = this.#period;
    return this.#inTurn(async () => {
      await locking;
      return work(period);
    });
  }

  /** Does the work after that of the earlier calls, whether they succeed or fail. */
  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#lastTurn.then(work);
    this.#lastTurn = turn.catch(() => {});
    return turn;
  }

  async #openVault(masterPassword: string, period: object): Promise<Vault> {
    const encrypted = await this.#sync();
    const account = await this.#open(encrypted, masterPassword, period);
    return this.#decrypt(account, encrypted);
  }

  #opened(): OpenAccount {
    if (this.#account) return this.#account;
    throw this.#session ? locked() : signedOut();
  }

  #sync(): Promise<EncryptedVault> {
    return this.#request((session) => session.sync());
  }

  /** Makes a request of the session, and lets go of it and of the keys if it turns out to be over. */
  async #request<T>(work: (session: Session) => Promise<T>): Promise<T> {
    const session = this.#session;
    if (!session) throw signedOut();
    try {
      return await work(session);
    } catch (error) {
      const isOver = error instanceof VaultClientError && error.code === "signed-out";
      if (isOver && this.#session === session) {
        this.#session = undefined;
        // Not a lock: the user may be signing in again by now.
        await this.#wipe();
      }
      throw error;
    }
  }

  async #open(source: AccountSource, masterPassword: string, period: object): Promise<OpenAccount> {
    const account = await openAccount(source, masterPassword);
    // A sync outside the turns may have ended the session meanwhile.
    if (this.#period !== period || !this.#session) {
      await account.lock();
      throw this.#session ? locked() : signedOut();
    }
    this.#account = account;
    this.#accountSource = { profile: source.profile, userDecryption: source.userDecryption };
    return account;
  }

  async #decrypt(account: OpenAccount, encrypted: EncryptedVault): Promise<Vault> {
    const { UnreadableDataError } = await loadCrypto();
    const decryptAll = async <Item extends { [field: string]: unknown }, Decrypted>(
      items: Item[],
      decrypt: (item: Item) => Promise<Decrypted>,
    ) => {
      const decrypted: Decrypted[] = [];
      const unreadableIds: string[] = [];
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
      return { decrypted, unreadableIds };
    };

    const records = await decryptAll(encrypted.ciphers, (record) => account.decryptRecord(record));
    const folders = await decryptAll(encrypted.folders, (folder) => account.decryptFolder(folder));
    if (this.#account !== account) throw locked();
    const { email, name } = encrypted.profile;
    return {
      email,
      name: name ?? email,
      records: records.decrypted,
      folders: folders.decrypted,
      unreadableRecordIds: records.unreadableIds,
      unreadableFolderIds: folders.unreadableIds,
    };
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
