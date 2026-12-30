import type { GeneratedPassword, PasswordOptions, VaultRecord } from "@credhold/crypto";
import { VaultClientError } from "../vault-client/errors";
import type { Credentials, Vault, VaultClient } from "../vault-client/vault-client";
import type { BrowserStore } from "./browser-store";
import { DraftKeeper, type Restored } from "./draft-keeper";
import { type Failure, failureOf, type SaveFailure, saveFailureOf } from "./failure";
import { watchIdle } from "./idle";

export type AccessState =
  | {
      status: "signed-out";
      /** Whose session has ended, so that they need not enter it again. */
      email?: string;
      notice?: "session-ended" | "server-not-told";
      /** Whether unsaved changes come back when the same account opens the vault. */
      hasDraft?: true;
    }
  | {
      status: "locked";
      email: string;
      notice?: "idle";
      /** Of a sign-in that began a session and could not open the vault. */
      failure?: Failure;
      hasDraft?: true;
    }
  | { status: "unlocked"; email: string; vault: Vault };

/** Nothing if a lock or the end of the session has made it pointless: then the state tells why. */
type Outcome<T> = { done: T } | { failure: SaveFailure } | undefined;

/** What reaches the other tabs of this browser, and not the tab that sent it. */
type Tabs = Pick<BroadcastChannel, "postMessage" | "addEventListener">;

const LOCK = "lock";
const SIGN_OUT = "sign-out";

const isCode = (error: unknown, code: string) =>
  error instanceof VaultClientError && error.code === code;

/**
 * Whether the user of this tab is signed in and has the vault open. It holds the only copy of the
 * decrypted vault, and drops it at the lock before anything else happens.
 *
 * The session is one for all the tabs, through the store, and each has its own keys. A lock by hand
 * locks all of them. One for want of activity locks only the tab that was left: the user may be
 * working in another.
 *
 * Unsaved changes of a form are encrypted before the lock and come back after the unlock. A sign-out
 * drops them.
 *
 * Whatever locks this tab or ends its session also stops the attempts to open the vault that began
 * before it, even one that still waits for the encryption to load.
 */
export class VaultAccess {
  readonly #store: BrowserStore;
  readonly #tabs: Tabs;
  readonly #loadClient: () => Promise<VaultClient>;
  readonly #listeners = new Set<() => void>();
  readonly #drafts = new DraftKeeper();
  #state: AccessState;
  #loading: Promise<VaultClient> | undefined;
  #client: VaultClient | undefined;
  /** Changes at every lock, sign-out and new attempt: an attempt opens the vault only within its own. */
  #period = {};
  /** The attempts that have reached the client, which may be saving a session. */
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
      if (data === SIGN_OUT) {
        this.#drafts.drop();
        // The store may not show it yet. This does not wait for it.
        this.#stopAttempts();
        void this.followStore();
      }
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

  /**
   * Returns why it failed, or nothing if it was stopped or the state tells how it ended. Call it as
   * soon as the user submits: it loads the encryption itself, and then calls `onReady`.
   */
  signIn(credentials: Credentials, onReady?: () => void): Promise<Failure | undefined> {
    // The user has seen it, and a failure would stand beside it.
    if (this.#state.status === "signed-out") {
      this.#change({ ...this.#state, notice: undefined });
    }
    return this.#attempt((client) => client.signIn(credentials), onReady);
  }

  /** The same as `signIn`, for the saved session. */
  unlock(masterPassword: string, onReady?: () => void): Promise<Failure | undefined> {
    return this.#attempt(async (client, isStopped) => {
      if (client.state === "signed-out") await client.restore();
      return isStopped() ? undefined : client.unlock(masterPassword);
    }, onReady);
  }

  /**
   * Whether this is the master password of the vault that is open. "stopped" if the vault has been
   * locked meanwhile: then the answer is no longer wanted. The check may keep the page from drawing,
   * so it begins after `shown`, which waits until the page shows that it is under way.
   */
  async confirm(
    masterPassword: string,
    shown?: () => Promise<void>,
  ): Promise<Failure | "confirmed" | "stopped"> {
    // Before anything is awaited: a lock from now on has to stop it.
    const period = this.#period;
    const isStopped = () => this.#period !== period;
    let failure: Failure | undefined;
    try {
      const client = await this.#load();
      await shown?.();
      if (isStopped()) return "stopped";
      await client.confirm(masterPassword);
    } catch (error) {
      failure = failureOf(error);
    }
    return isStopped() ? "stopped" : (failure ?? "confirmed");
  }

  /**
   * Saves a new record, or an edited one in place of the original, and puts it into the vault that the
   * page shows. See `VaultClient.saveRecord`.
   */
  async saveRecord(record: VaultRecord, original?: VaultRecord): Promise<Outcome<VaultRecord>> {
    return this.#work(async (client, isStopped) => {
      const saved = await client.saveRecord(record, original);
      if (isStopped() && this.#state.status !== "unlocked") {
        // The server has it, and the draft that the lock has kept would make a second one.
        this.#drafts.drop();
        if (this.#state.status === "locked") this.#change({ ...this.#state, hasDraft: undefined });
      }
      if (!saved || isStopped() || this.#state.status !== "unlocked") return undefined;
      const { vault } = this.#state;
      const others = vault.records.filter(({ id }) => id !== saved.id);
      this.#show({ ...this.#state, vault: { ...vault, records: [...others, saved] } });
      return saved;
    });
  }

  /** Reads the vault from the server anew. */
  async refresh(): Promise<Outcome<Vault>> {
    return this.#work(async (client, isStopped) => {
      const vault = await client.sync();
      if (isStopped() || this.#state.status !== "unlocked") return undefined;
      this.#show({ ...this.#state, vault });
      return vault;
    });
  }

  async generatePassword(options: PasswordOptions): Promise<GeneratedPassword> {
    return (await this.#load()).generatePassword(options);
  }

  /**
   * Has the unsaved changes of a form outlive a lock. The source gives them as they are now, or
   * nothing. Returns what stops it.
   */
  followDraft(source: () => object | undefined): () => void {
    return this.#drafts.follow(source);
  }

  /** The unsaved changes from before the unlock. The page of the vault takes them and then forgets. */
  get restored(): Restored | undefined {
    return this.#drafts.restored;
  }

  forgetRestored() {
    this.#drafts.restored = undefined;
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
    const signedOut: AccessState = { status: "signed-out" };
    this.#drafts.drop();
    this.#stopAttempts();
    this.#store.forget();
    this.#change(signedOut);
    this.#tabs.postMessage(SIGN_OUT);
    try {
      const client = await this.#load();
      if (client.state === "signed-out" && saved) await client.restore(saved);
      await client.signOut();
    } catch {
      // Otherwise the user is signing in again, and the notice would stand beside a failure of that.
      if (this.#state === signedOut) {
        this.#change({ status: "signed-out", notice: "server-not-told" });
      }
    }
  }

  /** Follows the other tabs: call it when the store has changed or may have. */
  async followStore(): Promise<void> {
    // An attempt may be saving its own session. Its end calls this again.
    if (this.#attempts > 0 || (await this.#isCurrent()) || this.#attempts > 0) return;
    this.#keepDraft();
    const saved = this.#store.read();
    // Without a session it may have ended by itself. For a sign-out the other tab sends a message.
    if (saved && !this.#drafts.isKeptFor(saved.email)) this.#drafts.drop();
    this.#stopAttempts();
    this.#change(this.#savedState());
    await this.#client?.restore();
  }

  async #isCurrent(): Promise<boolean> {
    if (this.#client && this.#client.state !== "signed-out") {
      // A sign-in that was stopped may have begun its session before.
      return this.#state.status !== "signed-out" && this.#client.isCurrent();
    }
    // The client has not taken up the session yet, or there is none.
    const saved = this.#store.read();
    return this.#state.status === "signed-out" ? !saved : saved?.email === this.#state.email;
  }

  #savedState(): AccessState {
    const saved = this.#store.read();
    const hasDraft = this.#drafts.isKept || undefined;
    return saved
      ? { status: "locked", email: saved.email, hasDraft }
      : { status: "signed-out", hasDraft };
  }

  #change(state: AccessState) {
    this.#stopWatching();
    if (state.status === "unlocked") this.#stopWatching = watchIdle(() => this.#lockHere("idle"));
    this.#show(state);
  }

  /** Without a new start of the 15 minutes, which only the user gives. */
  #show(state: AccessState) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  /** Encrypts the unsaved changes while the keys are still there. Goes before every lock. */
  #keepDraft() {
    if (this.#state.status !== "unlocked") return;
    this.#drafts.keep(this.#drafts.sealed(this.#client, this.#state.email));
  }

  #lockHere(notice?: "idle") {
    if (this.#state.status === "unlocked") {
      this.#keepDraft();
      const hasDraft = this.#drafts.isKept || undefined;
      this.#change({ status: "locked", email: this.#state.email, notice, hasDraft });
    }
    this.#stopAttempts();
  }

  #stopAttempts() {
    this.#period = {};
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

  /** Does what needs the server while the vault is open. */
  async #work<T>(
    work: (client: VaultClient, isStopped: () => boolean) => Promise<T | undefined>,
  ): Promise<Outcome<T>> {
    if (this.#state.status !== "unlocked") return undefined;
    const { email } = this.#state;
    const period = this.#period;
    const isStopped = () => this.#period !== period;
    // If the session turns out to be over, the keys are gone by the time that this is known.
    const draft = this.#drafts.sealed(this.#client, email);
    try {
      const done = await work(await this.#load(), isStopped);
      return done && { done };
    } catch (error) {
      if (isStopped()) return undefined;
      if (!isCode(error, "signed-out")) return { failure: saveFailureOf(error) };
      this.#drafts.keep(draft);
      const hasDraft = this.#drafts.isKept || undefined;
      this.#change({ status: "signed-out", email, notice: "session-ended", hasDraft });
      this.#stopAttempts();
      return undefined;
    }
  }

  async #attempt(
    open: (client: VaultClient, isStopped: () => boolean) => Promise<Vault | undefined>,
    onReady?: () => void,
  ): Promise<Failure | undefined> {
    // Before anything is awaited, so that whatever happens from now on counts as later.
    const period = {};
    this.#period = period;
    const isStopped = () => this.#period !== period;
    try {
      await this.prepare();
    } catch (error) {
      return isStopped() ? undefined : failureOf(error);
    }
    // Only now: until here the tab goes on following the others.
    this.#attempts += 1;
    try {
      const client = await this.#load();
      if (isStopped()) return undefined;
      onReady?.();
      const vault = await open(client, isStopped);
      // Another tab may have signed out, and its message may still be on the way.
      if (!isStopped() && !(await client.isCurrent())) this.#stopAttempts();
      if (!vault || isStopped()) return undefined;
      this.#drafts.restore(client, vault.email);
      this.isOpening = true;
      this.#change({ status: "unlocked", email: vault.email, vault });
      return undefined;
    } catch (error) {
      return isStopped() ? undefined : this.#explain(error);
    } finally {
      this.#attempts -= 1;
      void this.followStore();
    }
  }

  #explain(error: unknown): Failure | undefined {
    const { status, email } = this.#state;
    if (isCode(error, "signed-out")) {
      if (status === "locked") {
        const hasDraft = this.#drafts.isKept || undefined;
        this.#change({ status: "signed-out", email, notice: "session-ended", hasDraft });
      }
      return undefined;
    }
    const failure = failureOf(error);
    const saved = this.#store.read();
    if (status === "signed-out" && this.#client?.state === "locked" && saved) {
      const hasDraft = this.#drafts.isKeptFor(saved.email) || undefined;
      this.#change({ status: "locked", email: saved.email, failure, hasDraft });
      return undefined;
    }
    return failure;
  }
}
