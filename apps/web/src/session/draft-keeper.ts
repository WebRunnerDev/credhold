import type { VaultClient } from "../vault-client/vault-client";

/** What the page of the vault finds after an unlock: the draft, or nothing if it cannot be opened. */
export interface Restored {
  draft?: UnsavedDraft;
}

/** The unsaved changes of a form. Nothing here looks into the rest of them. */
export interface UnsavedDraft {
  /** Tells the form from every other. */
  form: string;
}

/** An encrypted draft, whose it is, and from where. Without a text the encryption has failed. */
interface SealedDraft {
  email: string;
  form: string;
  /** The time between two locks in which it was written. */
  period: object;
  text?: string;
}

/**
 * Keeps the unsaved changes of a form while the vault is locked: encrypted with the user key, and only
 * in the memory of the tab.
 */
export class DraftKeeper {
  #source: (() => UnsavedDraft | undefined) | undefined;
  #sealed: SealedDraft | undefined;

  /** After an unlock, until the page takes it or the vault is locked again. */
  restored: Restored | undefined;

  /** The source gives the unsaved changes as they are now, if there are any. Returns what stops it. */
  follow(source: () => UnsavedDraft | undefined): () => void {
    this.#source = source;
    return () => {
      if (this.#source === source) this.#source = undefined;
    };
  }

  /**
   * Encrypts what there is to keep now, and keeps this and nothing readable. It waits for nothing, so
   * that it fits right before a lock.
   */
  keep(client: VaultClient | undefined, email: string, period: object) {
    const draft = this.#source?.() ?? this.restored?.draft;
    this.drop();
    if (!draft) return;
    this.#sealed = { email, form: draft.form, period };
    try {
      this.#sealed.text = client?.sealDraft(JSON.stringify(draft));
    } catch {
      // The lock goes on. The user learns after the unlock that the changes are gone.
    }
  }

  drop() {
    this.#source = undefined;
    this.#sealed = undefined;
    this.restored = undefined;
  }

  /** Whether what is kept is of this form as it was then. */
  isFrom = (form: string | undefined, period: object) =>
    this.#sealed?.form === form && this.#sealed?.period === period;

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
      // The keys of the account may have been changed since. The page tells that the draft is lost.
    }
  }
}
