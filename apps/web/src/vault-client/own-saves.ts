import type { EncryptedRecord } from "@credhold/crypto";

/** A save on its way to the server, or one that the server may have taken without our knowing. */
interface Sent {
  /** The revisions that it goes over, back to the one that the user began from. */
  over: string[];
  /** The form that it came from, for a new record. */
  form?: string;
}

/** Every save wraps the key of the record anew, so no two have the same. */
const markOf = ({ key }: EncryptedRecord) => String(key);
const versionOf = (id: unknown, revisionDate: unknown) => `${id} ${revisionDate}`;

/**
 * Tells the versions of records that this client has saved from those of other devices, also when the
 * answer to a save was lost. It keeps nothing readable, so it outlives a lock.
 */
export class OwnSaves {
  readonly #sent = new Map<string, Sent>();
  readonly #versions = new Map<string, Sent>();
  readonly #created = new Map<string, string>();
  readonly #unanswered = new Set<string>();

  /** Goes before the request. */
  add(record: EncryptedRecord, sent: Sent) {
    this.#sent.set(markOf(record), sent);
    if (sent.form) this.#unanswered.add(sent.form);
  }

  /** Call it with every record that the server sends. */
  see(record: EncryptedRecord) {
    const sent = this.#sent.get(markOf(record));
    if (!sent) return;
    this.#versions.set(versionOf(record.id, record.revisionDate), sent);
    if (!sent.form) return;
    this.#created.set(sent.form, String(record.id));
    this.#unanswered.delete(sent.form);
  }

  /** The revisions that this one has replaced, all by saves from here. Nothing if it is not our own. */
  replacedBy(id: unknown, revisionDate: unknown): string[] | undefined {
    return this.#versions.get(versionOf(id, revisionDate))?.over;
  }

  /** The id of the record that a form of a new one has created. */
  createdFrom = (form: string | undefined) => (form ? this.#created.get(form) : undefined);

  /** Whether a form may have created a record that we do not know of. */
  isUnanswered = (form: string | undefined) => form !== undefined && this.#unanswered.has(form);
}
