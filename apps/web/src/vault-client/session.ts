import type { EncryptedRecord } from "@credhold/crypto";
import { VaultClientError } from "./errors";
import { type EncryptedVault, Refusal, type Server, type Tokens } from "./server";

/**
 * What outlives a visit: the tokens of the session and whose it is, and never a key or the master
 * password.
 */
export interface SavedSession extends Tokens {
  email: string;
}

/** Where the client keeps the session between visits. The page chooses the place. */
export interface SessionStore {
  load(): Promise<SavedSession | null>;
  save(session: SavedSession): Promise<void>;
  clear(): Promise<void>;
}

/** The session of the user on this device. Renews its session token when the server refuses it. */
export class Session {
  readonly #server: Server;
  readonly #store: SessionStore;
  #saved: SavedSession;
  #renewal: Promise<void> | undefined;

  constructor(server: Server, store: SessionStore, saved: SavedSession) {
    this.#server = server;
    this.#store = store;
    this.#saved = saved;
  }

  save(): Promise<void> {
    return this.#store.save(this.#saved);
  }

  sync(): Promise<EncryptedVault> {
    return this.#authorized((sessionToken) => this.#server.sync(sessionToken));
  }

  readRecord(id: string): Promise<EncryptedRecord> {
    return this.#authorized((sessionToken) => this.#server.readRecord(sessionToken, id));
  }

  saveRecord(record: EncryptedRecord): Promise<EncryptedRecord> {
    return this.#authorized((sessionToken) => this.#server.saveRecord(sessionToken, record));
  }

  /** Forgets the session here at once, and then ends it on the server, which may fail. */
  async end(deviceIdentifier: string): Promise<void> {
    await this.#forget();
    try {
      await this.#authorized((token) => this.#server.endSession(token, deviceIdentifier));
    } catch (error) {
      // It has ended already.
      if (!(error instanceof VaultClientError) || error.code !== "signed-out") throw error;
    }
  }

  /** Whether the store still has this session: another tab may have signed in or out since. */
  async isSaved(): Promise<boolean> {
    return (await this.#store.load())?.refreshToken === this.#saved.refreshToken;
  }

  /** Makes a request with the session token, and once more with a new one if it is refused. */
  async #authorized<T>(request: (sessionToken: string) => Promise<T>): Promise<T> {
    const { sessionToken } = this.#saved;
    try {
      return await request(sessionToken);
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
    }
    // Unless another request has renewed it by now.
    if (this.#saved.sessionToken === sessionToken) {
      this.#renewal ??= this.#renew().finally(() => {
        this.#renewal = undefined;
      });
      await this.#renewal;
    }
    try {
      return await request(this.#saved.sessionToken);
    } catch (error) {
      throw isUnauthorized(error) ? await this.#ended(error) : error;
    }
  }

  async #renew(): Promise<void> {
    const { refreshToken } = this.#saved;
    let tokens: Tokens;
    try {
      tokens = await this.#server.refresh(refreshToken);
    } catch (error) {
      const isOver = error instanceof Refusal && error.reasonCode === "invalid_grant";
      throw isOver ? await this.#ended(error) : error;
    }
    const isSaved = await this.isSaved();
    this.#saved = { ...this.#saved, ...tokens };
    if (isSaved) await this.save();
  }

  async #ended(cause: unknown): Promise<VaultClientError> {
    await this.#forget();
    return new VaultClientError("signed-out", "The session has ended", { cause });
  }

  async #forget(): Promise<void> {
    if (await this.isSaved()) await this.#store.clear();
  }
}

const isUnauthorized = (error: unknown) => error instanceof Refusal && error.status === 401;
