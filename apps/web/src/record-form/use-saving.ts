import type { VaultRecord } from "@credhold/crypto";
import { useEffect, useRef, useState } from "react";
import { getAccess } from "../session/access";
import type { SaveFailure } from "../session/failure";
import { applyDraft, type Faults, faultsOf, type RecordDraft } from "./draft";
import { conflictOf, type OpenForm } from "./open-form";

const NO_FAULTS: Faults = { name: false, addresses: [] };

interface Outcome {
  faults: Faults;
  failure?: SaveFailure | "not-opened";
}

interface SavingOptions {
  form: OpenForm;
  /** The record that is edited, as the vault has it. */
  record: VaultRecord | undefined;
  onSaved: (record: VaultRecord) => void;
  /** The vault has been read anew. */
  onRefreshed: () => void;
}

/** Saves the draft, and reads the new version of a record that was changed elsewhere. */
export function useSaving({ form, record, onSaved, onRefreshed }: SavingOptions) {
  const [work, setWork] = useState<"saving" | "opening">();
  const isRunning = useRef(false);
  const [outcome, setOutcome] = useState<Outcome>({ faults: NO_FAULTS, failure: form.failure });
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
    if (faults.name || faults.addresses.length > 0) return fail({ faults });
    const conflict = conflictOf(draft, record);
    if (conflict) return fail({ faults, failure: conflict });
    isRunning.current = true;
    setWork("saving");
    setOutcome({ faults });
    const saved = await getAccess().saveRecord(applyDraft(draft, record), record);
    isRunning.current = false;
    // Without an outcome the vault is locked, and it has taken the draft along.
    if (isLeft.current || !saved) return;
    setWork(undefined);
    if ("done" in saved) onSaved(saved.done);
    else fail({ faults, failure: saved.failure });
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
    else fail({ faults: NO_FAULTS, failure: "not-opened" });
  };

  return { save, openNewVersion, work, isRunning, outcome, failedAttempts };
}
