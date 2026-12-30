import type { EncryptedRecord } from "@credhold/crypto";

/** A save on its way to the server, or one that the server may have taken without our knowing. */
interface Sent {
  /** The revisions that it goes over, back to the one that the user began from. */
  over: string[];
  /** The form that it came from, for a new record. */
  form?: string;
}

/**
 * What the server does not keep as the content of a record, or what is the user's own on it and may
 * change without a new revision: `NOT_CONTENT` in vault/record-request.ts of packages/server/src. In
 * lowercase. A field missing here only makes an own save look like one of another device.
 */
const NOT_CONTENT = new Set([
  ...["id", "object", "creationdate", "revisiondate", "deleteddate", "archiveddate"],
  ...["organizationid", "organizationusetotp", "collectionids", "edit", "viewpassword"],
  ...["permissions", "attachments", "attachments2", "folderid", "favorite"],
  ...["encryptedfor", "encryptedbykeyid", "lastknownrevisiondate"],
]);

/** The same for every way to write the same: the server changes the case of names and adds nulls. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  return Object.entries(value)
    .filter(([, field]) => field !== undefined && field !== null)
    .map(([name, field]) => [name.charAt(0).toLowerCase() + name.slice(1), canonical(field)])
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
}

const contentOf = (record: EncryptedRecord) =>
  JSON.stringify(
    canonical({
      ...Object.fromEntries(
        Object.entries(record).filter(([name]) => !NOT_CONTENT.has(name.toLowerCase())),
      ),
      reprompt: record.reprompt ?? 0,
    }),
  );

const versionOf = (id: unknown, revisionDate: unknown) => `${id} ${revisionDate}`;

/**
 * Tells the versions of records that this client has saved from those of other devices, also when the
 * answer to a save was lost. It keeps nothing readable, so it outlives a lock.
 */
export class OwnSaves {
  /**
   * By the wrapped key, which every save of ours wraps anew. It is not enough to know a version by:
   * some apps send it back as it was with content of their own.
   */
  readonly #sent = new Map<string, Sent & { content: string }>();
  readonly #versions = new Map<string, Sent>();
  readonly #created = new Map<string, string>();
  /** The wrapped keys that a form has sent, until the record that it created is known. */
  readonly #unanswered = new Map<string, string[]>();

  /** Goes before the request. */
  add(record: EncryptedRecord, sent: Sent) {
    const key = String(record.key);
    this.#sent.set(key, { ...sent, content: contentOf(record) });
    if (sent.form) this.#unanswered.set(sent.form, [...this.unanswered(sent.form), key]);
  }

  /** Call it with every record that the server sends. */
  see(record: EncryptedRecord) {
    const sent = this.#sent.get(String(record.key));
    if (!sent) return;
    // Created here in any case, but perhaps changed elsewhere since.
    if (sent.form) this.setCreated(sent.form, record);
    if (sent.content !== contentOf(record)) return;
    this.#versions.set(versionOf(record.id, record.revisionDate), sent);
  }

  setCreated(form: string, record: EncryptedRecord) {
    this.#created.set(form, String(record.id));
    this.#unanswered.delete(form);
  }

  /** The revisions that this one has replaced, all by saves from here. Nothing if it is not our own. */
  replacedBy(id: unknown, revisionDate: unknown): string[] | undefined {
    return this.#versions.get(versionOf(id, revisionDate))?.over;
  }

  /** The id of the record that a form of a new one has created. */
  createdFrom = (form: string | undefined) => (form ? this.#created.get(form) : undefined);

  /** The wrapped keys of the records that a form may have created without our knowing. */
  unanswered = (form: string | undefined) => (form && this.#unanswered.get(form)) || [];
}
