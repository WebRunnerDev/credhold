import type { EncryptedRecord, OpenAccount, VaultRecord } from "@credhold/crypto";
import { locked, VaultClientError } from "./errors";
import { OwnSaves } from "./own-saves";
import { withHistory } from "./password-history";
import { OUT_OF_DATE, Refusal, rename, TOO_LARGE } from "./server";

export interface SaveOptions {
  /** Which form the record comes from. A new one that is saved again from there makes no second. */
  form?: string;
  /** Whether a changed record has everything that is being saved. Then it counts as saved. */
  isIn?: (current: VaultRecord) => boolean;
}

interface Requests {
  /** All the records of the vault, which `own` has seen. */
  sync: () => Promise<EncryptedRecord[]>;
  read: (id: string) => Promise<EncryptedRecord>;
  save: (record: EncryptedRecord) => Promise<EncryptedRecord>;
}

/** The keys that a save began with. */
interface Keys {
  account: OpenAccount;
  isOpen: () => boolean;
}

/** Saves records over what the server has, and never over a change of another device. */
export class RecordSaver {
  readonly own = new OwnSaves();
  readonly #requests: Requests;
  /** The ends of the last saves, by the record or the form. The next of the same waits for it. */
  readonly #lastSaves = new Map<string, Promise<unknown>>();

  constructor(requests: Requests) {
    this.#requests = requests;
  }

  /**
   * Saves a new record, or an edited one in place of the original that the edit began from, and
   * returns it as the server has it now. Fails with "out-of-date" if another device has changed the
   * record since: then nothing is overwritten. What this client itself has saved meanwhile is no such
   * change. A folder or a favorite mark that the edit leaves alone stays as the server has it: its
   * change does not make a new revision, and an edit always sends both.
   *
   * After a lock a record that is not on its way yet is not sent. If the server has taken it by the
   * time of a lock, returns nothing.
   */
  save(keys: Keys, record: VaultRecord, original?: VaultRecord, options: SaveOptions = {}) {
    return this.#afterSaveOf(original?.id ?? options.form, () =>
      this.#save(keys, record, original, options),
    );
  }

  async #save(
    { account, isOpen }: Keys,
    record: VaultRecord,
    original: VaultRecord | undefined,
    { form, isIn }: SaveOptions,
  ): Promise<VaultRecord | undefined> {
    /** Work with the keys, which a lock takes away. */
    const whileOpen = async <T>(work: () => Promise<T>): Promise<T> => {
      if (!isOpen()) throw locked();
      const done = await work().catch((error) => {
        throw isOpen() ? error : locked();
      });
      if (!isOpen()) throw locked();
      return done;
    };

    const current = await whileOpen(() => this.#read(account, original, form));
    let saving = record;
    let over: string[] = [];
    if (current) {
      const now = await whileOpen(() => account.decryptRecord(current));
      const revision = String(now.revisionDate);
      const before = original?.revisionDate;
      if (before !== revision && isIn?.(now)) return now;
      const replaced = this.own.replacedBy(now.id, revision);
      // Without an original it is the record that this form has created.
      const isOwn = replaced && (!before || replaced.includes(before));
      if (before !== revision && !isOwn) throw outOfDate();
      saving = withHistory(putOver(now, record, original), now, new Date());
      over = [revision, ...(replaced ?? [])];
    }
    // A new one may be a copy, and then it brings the key of the record that it was made from.
    const hasNewKey = !original;
    const encrypted = await whileOpen(() => account.encryptRecord(saving, { hasNewKey }));
    this.own.add(encrypted, { over, form: current ? undefined : form });
    const saved = await this.#requests
      .save(encrypted)
      .catch(rename(OUT_OF_DATE, "out-of-date", CHANGED))
      .catch(rename(TOO_LARGE, "record-too-large", "The record is too large"))
      .catch(renameMissing);
    this.own.see(saved);
    if (!isOpen()) return undefined;
    return account.decryptRecord(saved).catch((error) => {
      if (isOpen()) throw error;
      return undefined;
    });
  }

  /** The record that a save goes over, as the server has it now, or nothing for a new one. */
  async #read(account: OpenAccount, original: VaultRecord | undefined, form?: string) {
    if (!original && form) await this.#findCreated(account, form);
    const id = original?.id ?? this.own.createdFrom(form);
    if (!id) return undefined;
    const current = await this.#requests.read(id).catch(renameMissing);
    this.own.see(current);
    if (current.deletedDate) throw new VaultClientError("record-gone", "It is in the trash");
    return current;
  }

  /** Looks for the record that a save of this form without an answer may have created. */
  async #findCreated(account: OpenAccount, form: string) {
    if (this.own.unanswered(form).length === 0) return;
    const records = await this.#requests.sync();
    // Nothing is left if the sync has shown the record as it was sent. An edit wraps its key anew.
    const created = await account.findByKey(records, this.own.unanswered(form));
    if (created) this.own.setCreated(form, created);
  }

  /** Two saves of a record at once would take each other for a change of another device. */
  async #afterSaveOf<T>(key: string | undefined, save: () => Promise<T>): Promise<T> {
    if (!key) return save();
    const saving = (this.#lastSaves.get(key) ?? Promise.resolve()).then(save);
    const end = saving.catch(() => {});
    this.#lastSaves.set(key, end);
    try {
      return await saving;
    } finally {
      if (this.#lastSaves.get(key) === end) this.#lastSaves.delete(key);
    }
  }
}

/** The edited record over the one that the server has now. */
function putOver(now: VaultRecord, record: VaultRecord, original?: VaultRecord): VaultRecord {
  const { id, revisionDate } = now;
  const isMoved = (record.folderId || "") !== (original?.folderId || "");
  const isMarked = record.favorite !== (original?.favorite ?? false);
  return {
    ...{ ...record, id, revisionDate },
    folderId: isMoved ? record.folderId : now.folderId,
    favorite: isMarked ? record.favorite : now.favorite,
  };
}

const CHANGED = "The record was changed on another device";
const outOfDate = () => new VaultClientError("out-of-date", CHANGED);

function renameMissing(cause: unknown): never {
  if (!(cause instanceof Refusal) || cause.status !== 404) throw cause;
  throw new VaultClientError("record-gone", "The record is not there any more", { cause });
}
