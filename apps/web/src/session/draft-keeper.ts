import type { VaultClient } from "../vault-client/vault-client";

/** What the page of the vault finds after an unlock: the draft, or nothing if it cannot be opened. */
export interface Restored {
  draft?: unknown;
}

/** An encrypted draft and whose it is. Without a text the encryption has failed. */
interface SealedDraft {
  email: string;
  text?: string;
}

/**
 * Keeps the unsaved changes of a form while the vault is locked: encrypted with the user key, and only
 * in the memory of the tab. It never looks into them.
 */
export class DraftKeeper {
  #source: (() => object | undefined) | undefined;
  #sealed: SealedDraft | undefined;

  /** After an unlock, until the page takes it or the vault is locked again. */
  restored: Restored | undefined;

  /** The source gives the unsaved changes as they are now, if there are any. Returns what stops it. */
  follow(source: () => object | undefined): () => void {
    this.#source = source;
    return () => {
      if (this.#source === source) this.#source = undefined;
    };
  }

  /** What there is to keep now, encrypted. It waits for nothing, so that it fits right before a lock. */
  sealed(client: VaultClient | undefined, email: string): SealedDraft | undefined {
    const draft = this.#source?.() ?? this.restored?.draft;
    if (!draft) return undefined;
    try {
      return { email, text: client?.sealDraft(JSON.stringify(draft)) };
    } catch {
      // The lock goes on. The user learns after the unlock that the changes are gone.
      return { email };
    }
  }

  /** Keeps this and nothing readable. */
  keep(sealed: SealedDraft | undefined) {
    this.drop();
    this.#sealed = sealed;
  }

  drop() {
    this.#source = undefined;
    this.#sealed = undefined;
    this.restored = undefined;
  }

  isKeptFor = (email: string) => this.#sealed?.email === email;

  get isKept() {
    return this.#sealed !== undefined;
  }

  /** Opens the draft in the vault that has just been opened. That of another account is dropped. */
  restore(client: VaultClient, email: string) {
    const sealed = this.#sealed;
    this.drop();
    if (sealed?.email !== email) return;
    this.restored = {};
    try {
      if (sealed.text) this.restored = { draft: JSON.parse(client.openDraft(sealed.text)) };
    } catch {
      // The keys of the account have been changed since.
    }
  }
}
