import type { VaultRecord } from "@credhold/crypto";
import type { SaveOptions } from "../vault-client/record-saver";
import type { Vault, VaultClient } from "../vault-client/vault-client";
import type { AccessState, Outcome } from "./access-state";
import { saveFailureOf } from "./failure";

/** What the work needs of the access that it belongs to. */
interface Access {
  getState: () => AccessState;
  show: (state: AccessState) => void;
  load: () => Promise<VaultClient>;
  /** Another object after every lock and at every attempt to open the vault. */
  getPeriod: () => object;
  /** The server has taken a record of this form, and a lock came before its answer. */
  onLateSave: (form: string | undefined, period: object) => void;
}

/** What the page of the open vault does with the server. A lock makes its outcome pointless. */
export class VaultWork {
  readonly #access: Access;
  readonly #saving = new Set<string>();

  constructor(access: Access) {
    this.#access = access;
  }

  /** The records whose save is under way. */
  get savingIds() {
    return [...this.#saving];
  }

  /**
   * Saves a new record, or an edited one in place of the original, and puts it into the vault that the
   * page shows. One that turns out to be gone goes out of it. See `RecordSaver`.
   */
  async saveRecord(
    record: VaultRecord,
    original?: VaultRecord,
    options: SaveOptions = {},
  ): Promise<Outcome<VaultRecord>> {
    const period = this.#access.getPeriod();
    const id = original?.id;
    if (id) this.#showSaving(id, true);
    const outcome = await this.#do(async (client, isStopped) => {
      const saved = await client.saveRecord(record, original, options);
      if (isStopped()) this.#access.onLateSave(options.form, period);
      const state = this.#access.getState();
      if (!saved || isStopped() || state.status !== "unlocked") return undefined;
      this.#replaceRecord(saved.id, [saved]);
      return saved;
    });
    if (outcome && "failure" in outcome && outcome.failure === "record-gone") {
      this.#replaceRecord(id, []);
    }
    if (id) this.#showSaving(id, false);
    return outcome;
  }

  async refresh(): Promise<Outcome<Vault>> {
    return this.#do(async (client, isStopped) => {
      const vault = await client.sync();
      const state = this.#access.getState();
      if (isStopped() || state.status !== "unlocked") return undefined;
      this.#access.show({ ...state, vault });
      return vault;
    });
  }

  #replaceRecord(id: string | undefined, records: VaultRecord[]) {
    const state = this.#access.getState();
    if (state.status !== "unlocked") return;
    const others = state.vault.records.filter((other) => other.id !== id);
    this.#access.show({ ...state, vault: { ...state.vault, records: [...others, ...records] } });
  }

  #showSaving(id: string, isSaving: boolean) {
    if (isSaving) this.#saving.add(id);
    else this.#saving.delete(id);
    const state = this.#access.getState();
    if (state.status === "unlocked") this.#access.show({ ...state, savingIds: this.savingIds });
  }

  async #do<T>(
    work: (client: VaultClient, isStopped: () => boolean) => Promise<T | undefined>,
  ): Promise<Outcome<T>> {
    if (this.#access.getState().status !== "unlocked") return undefined;
    const period = this.#access.getPeriod();
    const isStopped = () => this.#access.getPeriod() !== period;
    try {
      const done = await work(await this.#access.load(), isStopped);
      return done && { done };
    } catch (error) {
      // If the session has ended, the access has told of it by now.
      return isStopped() ? undefined : { failure: saveFailureOf(error) };
    }
  }
}
