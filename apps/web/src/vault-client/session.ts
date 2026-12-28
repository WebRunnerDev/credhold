import { VaultClientError } from "./errors";
import { type EncryptedVault, Refusal, type Server, type Tokens } from "./server";

/** What outlives a visit: the tokens of the session, and never a key or the master password. */
export type SavedSession = Tokens;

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
  #tokens: Tokens;
  #renewal: Promise<void> | undefined;

  constructor(server: Server, store: SessionStore, tokens: Tokens) {
    this.#server = server;
    this.#store = store;
    this.#tokens = tokens;
  }

  save(): Promise<void> {
    return this.#store.save(this.#tokens);
  }

  async sync(): Promise<EncryptedVault> {
    const { sessionToken } = this.#tokens;
    try {
      return await this.#server.sync(sessionToken);
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
    }
    // Unless another request has renewed it by now.
    if (this.#tokens.sessionToken === sessionToken) {
      this.#renewal ??= this.#renew().finally(() => {
        this.#renewal = undefined;
      });
      await this.#renewal;
    }
    try {
      return await this.#server.sync(this.#tokens.sessionToken);
    } catch (error) {
      throw isUnauthorized(error) ? await this.#end(error) : error;
    }
  }

  async #renew(): Promise<void> {
    const { refreshToken } = this.#tokens;
    let tokens: Tokens;
    try {
      tokens = await this.#server.refresh(refreshToken);
    } catch (error) {
      const isOver = error instanceof Refusal && error.reasonCode === "invalid_grant";
      throw isOver ? await this.#end(error) : error;
    }
    const isSaved = await this.#isSaved();
    this.#tokens = tokens;
    if (isSaved) await this.save();
  }

  async #end(cause: unknown): Promise<VaultClientError> {
    if (await this.#isSaved()) await this.#store.clear();
    return new VaultClientError("signed-out", "The session has ended", { cause });
  }

  /** Whether the store still has this session: another tab may have signed in or out since. */
  async #isSaved(): Promise<boolean> {
    return (await this.#store.load())?.refreshToken === this.#tokens.refreshToken;
  }
}

const isUnauthorized = (error: unknown) => error instanceof Refusal && error.status === 401;
