import { useEffect, useRef, useState } from "react";
import { getAccess } from "./access";
import { type Failure, failureOf } from "./failure";
import type { VaultAccess } from "./vault-access";

interface Outcome<Field extends string> {
  /** The fields that have to be corrected before anything is sent. */
  faults: Partial<Record<Field, boolean>>;
  failure?: Failure;
}

/** The work behind a form that opens the vault. If it succeeds, the form gives way to the vault. */
export function useAttempt<Field extends string>(initialFailure?: Failure) {
  const isRunning = useRef(false);
  const [progress, setProgress] = useState<"loading" | "opening">();
  /** Of the last attempt, less what the user has corrected since. */
  const [outcome, setOutcome] = useState<Outcome<Field>>({ faults: {}, failure: initialFailure });
  const [failedAttempts, setFailedAttempts] = useState(0);

  useEffect(() => {
    // If it fails, the user learns of it on submitting, when it is tried once more.
    getAccess()
      .prepare()
      .catch(() => {});
  }, []);

  const attempt = async (open: (access: VaultAccess) => Promise<Failure | undefined>) => {
    const access = getAccess();
    setProgress(access.isReady ? "opening" : "loading");
    try {
      await access.prepare();
      setProgress("opening");
      return await open(access);
    } catch (error) {
      return failureOf(error);
    }
  };

  const submit = async (
    faults: Outcome<Field>["faults"],
    open: (access: VaultAccess) => Promise<Failure | undefined>,
  ) => {
    if (isRunning.current) return;
    if (Object.values(faults).some(Boolean)) {
      setOutcome({ faults });
      setFailedAttempts((count) => count + 1);
      return;
    }
    isRunning.current = true;
    setOutcome({ faults: {} });
    const failure = await attempt(open);
    isRunning.current = false;
    setProgress(undefined);
    if (failure) {
      setOutcome({ faults: {}, failure });
      setFailedAttempts((count) => count + 1);
    }
  };

  /** Takes back what was said of a field that the user is correcting. */
  const forget = (field: Field) =>
    setOutcome(({ faults, failure }) => ({
      faults: { ...faults, [field]: false },
      failure:
        failure === "wrong-email-or-password" || failure === "wrong-master-password"
          ? undefined
          : failure,
    }));

  return { submit, forget, progress, outcome, failedAttempts };
}
