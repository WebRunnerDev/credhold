import { VaultClientError } from "../vault-client/errors";
import type { Credentials, Vault, VaultClient } from "../vault-client/vault-client";
import type { BrowserStore } from "./browser-store";
import { type Failure, failureOf } from "./failure";
import { watchIdle } from "./idle";

export type AccessState =
  | {
      status: "signed-out";
      /** Whose session has ended, so that they need not enter it again. */
      email?: string;
      notice?: "session-ended" | "server-not-told";
    }
  | {
      status: "locked";
      email: string;
      notice?: "idle";
      /** Of a sign-in that began a session and could not open the vault. */
      failure?: Failure;
    }
  | { status: "unlocked"; email: string; vault: Vault };

/** What reaches the other tabs of this browser, and not the tab that sent it. */
type Tabs = Pick<BroadcastChannel, "postMessage" | "addEventListener">;

const LOCK = "lock";

const isCode = (error: unknown, code: string) =>
  error instanceof VaultClientError && error.code === code;

/**
 * Whether the user of this tab is signed in and has the vault open. It holds the only copy of the
 * decrypted vault, and drops it at the lock before anything else happens.
 *
 * The session is one for all the tabs, through the store, and each has its own keys. A lock by hand
 * locks all of them. One for want of activity locks only the tab that was left: the user may be
 * working in another.
 */
export class VaultAccess {
  readonly #store: BrowserStore;
  readonly #tabs: Tabs;
  readonly #loadClient: () => Promise<VaultClient>;
  readonly #listeners = new Set<() => void>();
  #state: AccessState;
  #loading: Promise<VaultClient> | undefined;
  #client: VaultClient | undefined;
  #attempts = 0;
  #stopWatching = () => {};

  /** Whether the encryption is there, so that an attempt begins at once. */
  isReady = false;
  /** Whether the vault has just been opened and its page has not yet appeared. */
  isOpening = false;

  constructor(options: {
    store: BrowserStore;
    tabs: Tabs;
    /** The client with this store. Called again after a failure. */
    loadClient: () => Promise<VaultClient>;
  }) {
    this.#store = options.store;
    this.#tabs = options.tabs;
    this.#loadClient = options.loadClient;
    this.#state = this.#savedState();
    this.#tabs.addEventListener("message", ({ data }) => {
      if (data === LOCK) this.#lockHere();
    });
  }

  readonly getState = (): AccessState => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Loads the encryption ahead of the attempt. */
  async prepare(): Promise<void> {
    const client = await this.#load();
    await client.prepare();
    this.isReady = true;
  }

  /** Returns why it failed, or nothing if the state tells how it ended. */
  signIn(credentials: Credentials): Promise<Failure | undefined> {
    // The user has seen it, and a failure would stand beside it.
    if (this.#state.status === "signed-out") {
      this.#change({ status: "signed-out", email: this.#state.email });
    }
    return this.#attempt((client) => client.signIn(credentials));
  }

  /** Returns the same as `signIn`. */
  unlock(masterPassword: string): Promise<Failure | undefined> {
    return this.#attempt(async (client) => {
      if (client.state === "signed-out") await client.restore();
      return client.unlock(masterPassword);
    });
  }

  /** Locks the vault in every tab. */
  lock() {
    this.#lockHere();
    this.#tabs.postMessage(LOCK);
  }

  /** Locks the vault when the user leaves the page, which a browser may keep to show it again. */
  leave() {
    this.#lockHere();
  }

  /** Signs out in every tab at once, and then tells the server, which may fail. */
  async signOut(): Promise<void> {
    const saved = this.#store.read();
    this.#store.forget();
    this.#change({ status: "signed-out" });
    try {
      const client = await this.#load();
      if (client.state === "signed-out" && saved) await client.restore(saved);
      await client.signOut();
    } catch {
      if (this.#state.status === "signed-out") {
        this.#change({ status: "signed-out", notice: "server-not-told" });
      }
    }
  }

  /** Follows the other tabs: call it when the store has changed or may have. */
  async followStore(): Promise<void> {
    // An attempt may be saving its own session. Its end calls this again.
    if (this.#attempts > 0 || (await this.#isCurrent()) || this.#attempts > 0) return;
    this.#change(this.#savedState());
    await this.#client?.restore();
  }

  async #isCurrent(): Promise<boolean> {
    if (this.#client && this.#client.state !== "signed-out") return this.#client.isCurrent();
    // The client has not taken up the session yet, or there is none.
    const saved = this.#store.read();
    return this.#state.status === "signed-out" ? !saved : saved?.email === this.#state.email;
  }

  #savedState(): AccessState {
    const saved = this.#store.read();
    return saved ? { status: "locked", email: saved.email } : { status: "signed-out" };
  }

  #change(state: AccessState) {
    this.#stopWatching();
    this.#state = state;
    if (state.status === "unlocked") this.#stopWatching = watchIdle(() => this.#lockHere("idle"));
    for (const listener of this.#listeners) listener();
  }

  #lockHere(notice?: "idle") {
    if (this.#state.status === "unlocked") {
      this.#change({ status: "locked", email: this.#state.email, notice });
    }
    // Also stops an attempt that is under way.
    void this.#client?.lock();
  }

  #load(): Promise<VaultClient> {
    this.#loading ??= this.#loadClient().then(
      (client) => {
        this.#client = client;
        return client;
      },
      (error) => {
        this.#loading = undefined;
        throw error;
      },
    );
    return this.#loading;
  }

  async #attempt(open: (client: VaultClient) => Promise<Vault>): Promise<Failure | undefined> {
    this.#attempts += 1;
    try {
      const client = await this.#load();
      const vault = await open(client);
      // A lock may have come between the last step of the client and this one.
      if (client.state !== "unlocked") return undefined;
      this.isOpening = true;
      this.#change({ status: "unlocked", email: vault.email, vault });
      return undefined;
    } catch (error) {
      return this.#explain(error);
    } finally {
      this.#attempts -= 1;
      void this.followStore();
    }
  }

  #explain(error: unknown): Failure | undefined {
    const { status, email } = this.#state;
    if (isCode(error, "signed-out")) {
      // Otherwise the user has signed out in the meantime.
      if (status === "locked") {
        this.#change({ status: "signed-out", email, notice: "session-ended" });
      }
      return undefined;
    }
    const failure = isCode(error, "locked") ? undefined : failureOf(error);
    const saved = this.#store.read();
    if (status === "signed-out" && this.#client?.state === "locked" && saved) {
      this.#change({ status: "locked", email: saved.email, failure });
      return undefined;
    }
    return failure;
  }
}
