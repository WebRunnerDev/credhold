import type { VaultRecord } from "@credhold/crypto";
import { useEffect, useRef, useState } from "react";
import { getAccess } from "../session/access";
import type { SaveFailure } from "../session/failure";
import { applyDraft, type Faults, faultsOf, isInRecord, type RecordDraft } from "./draft";
import type { OpenForm } from "./open-form";

const NO_FAULTS: Faults = { name: false, addresses: [], fields: [] };

interface Outcome {
  faults: Faults;
  failure?: SaveFailure;
  /** Whether it was the new version that did not load, and not the save that failed. */
  isNotOpened?: boolean;
  /** Whether the edited record is not there any more. */
  isGone?: boolean;
}

interface SavingOptions {
  form: OpenForm;
  /** Whether a save is under way. */
  onSaving: (isSaving: boolean) => void;
  onSaved: (record: VaultRecord) => void;
  /** The vault has been read anew. */
  onRefreshed: () => void;
}

/** Saves the draft, and reads the new version of a record that was changed elsewhere. */
export function useSaving({ form, onSaving, onSaved, onRefreshed }: SavingOptions) {
  const [work, setWork] = useState<"saving" | "opening">();
  const isRunning = useRef(false);
  const [outcome, setOutcome] = useState<Outcome>(() =>
    withGone({ faults: NO_FAULTS, failure: form.failure }),
  );
  const [failedAttempts, setFailedAttempts] = useState(form.failure ? 1 : 0);
  /** Whether the user has left the form, and nothing here may touch the page any more. */
  const isLeft = useRef(false);
  useEffect(() => {
    isLeft.current = false;
    return () => {
      isLeft.current = true;
    };
  }, []);

  const fail = (next: Outcome) => {
    setOutcome(next);
    setFailedAttempts((count) => count + 1);
  };

  const save = async (draft: RecordDraft) => {
    if (isRunning.current) return;
    const faults = faultsOf(draft);
    if (faults.name || faults.addresses.length + faults.fields.length > 0) return fail({ faults });
    isRunning.current = true;
    setWork("saving");
    onSaving(true);
    setOutcome({ faults });
    const saved = await getAccess().saveRecord(applyDraft(draft), draft.original, {
      form: draft.form,
      isIn: (current) => isInRecord(draft, current),
    });
    isRunning.current = false;
    // Without an outcome the vault is locked, and it has taken the draft along.
    if (isLeft.current || !saved) return;
    setWork(undefined);
    onSaving(false);
    if ("done" in saved) onSaved(saved.done);
    else fail(withGone({ faults, failure: saved.failure }));
  };

  const openNewVersion = async () => {
    if (isRunning.current) return;
    isRunning.current = true;
    setWork("opening");
    const vault = await getAccess().refresh();
    isRunning.current = false;
    if (isLeft.current || !vault) return;
    setWork(undefined);
    if ("done" in vault) onRefreshed();
    else fail({ ...outcome, failure: vault.failure, isNotOpened: true });
  };

  return { save, openNewVersion, work, isRunning, outcome, failedAttempts };
}

const withGone = (outcome: Outcome): Outcome => ({
  ...outcome,
  isGone: outcome.failure === "record-gone",
});
