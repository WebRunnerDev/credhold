import type { VaultRecord } from "@credhold/crypto";
import type { Restored } from "../session/draft-keeper";
import type { SaveFailure } from "../session/failure";
import { isInRecord, type RecordDraft } from "./draft";

/** What the form begins with. Another object for every form that is opened. */
export interface OpenForm {
  draft: RecordDraft;
  /** Why it cannot be saved, if that is known already. */
  failure?: SaveFailure;
  isRestored?: boolean;
}

/** What is known of the saves of this tab. */
interface Saves {
  /** The id of the record that a form has created. */
  createdFrom: (form: string) => string | undefined;
  /** Whether all that has happened to a record between two revisions are saves of this tab. */
  isOwnChange: (id: string, from: string, to: string) => boolean;
}

/** The record that has all of the draft in it: the draft has been saved, here or elsewhere. */
export function savedFrom(draft: RecordDraft, records: VaultRecord[], saves: Saves) {
  const savedId = draft.original?.id ?? saves.createdFrom(draft.form);
  const record = savedId ? records.find(({ id }) => id === savedId) : undefined;
  return record && isInRecord(draft, record) ? record : undefined;
}

/** Why the draft cannot go over the record that the vault has now, as far as it is known. */
function conflictOf(
  original: VaultRecord,
  record: VaultRecord | undefined,
  saves: Saves,
): SaveFailure | undefined {
  if (!record) return "record-gone";
  const { id = "", revisionDate: from = "" } = original;
  const { revisionDate: to = "" } = record;
  return from === to || saves.isOwnChange(id, from, to) ? undefined : "out-of-date";
}

interface AfterUnlock {
  form?: OpenForm;
  /** The record to show. */
  selectedId?: string;
  /** Whether there were unsaved changes that could not be opened. */
  isLost?: boolean;
}

/** What to do with the unsaved changes from before a lock. */
export function afterUnlock(
  restored: Restored | undefined,
  records: VaultRecord[],
  saves: Saves,
): AfterUnlock {
  if (!restored) return {};
  // Only this page writes drafts, and what is encrypted with the user key has not been touched.
  const draft = restored.draft as RecordDraft | undefined;
  if (!draft) return { isLost: true };
  // A save whose answer the lock has cut off, or the same edit on another device.
  const saved = savedFrom(draft, records, saves);
  if (saved) return { selectedId: saved.id };
  const { original } = draft;
  const record = original && records.find(({ id }) => id === original.id);
  const failure = original && conflictOf(original, record, saves);
  return { form: { draft, failure, isRestored: true }, selectedId: record?.id };
}
