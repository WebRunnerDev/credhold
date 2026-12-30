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

/** Why the draft cannot go over the record that the vault has now. It is not even sent then. */
export function conflictOf(
  { id, revisionDate }: RecordDraft,
  record: VaultRecord | undefined,
): SaveFailure | undefined {
  if (!id) return undefined;
  if (!record) return "record-gone";
  return record.revisionDate === revisionDate ? undefined : "out-of-date";
}

interface AfterUnlock {
  form?: OpenForm;
  /** The record to show. */
  selectedId?: string;
  /** Whether there were unsaved changes that could not be opened. */
  isLost?: boolean;
}

/** What to do with the unsaved changes from before a lock. */
export function afterUnlock(restored: Restored | undefined, records: VaultRecord[]): AfterUnlock {
  if (!restored) return {};
  // Only this page writes drafts, and what is encrypted with the user key has not been touched.
  const draft = restored.draft as RecordDraft | undefined;
  if (!draft) return { isLost: true };
  const record = draft.id ? records.find(({ id }) => id === draft.id) : undefined;
  // A save whose answer the lock has cut off, or the same edit on another device.
  if (record && isInRecord(draft, record)) return { selectedId: record.id };
  const failure = conflictOf(draft, record);
  return { form: { draft, failure, isRestored: true }, selectedId: record?.id };
}
