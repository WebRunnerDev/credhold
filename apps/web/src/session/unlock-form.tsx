import { type SubmitEvent, useEffect, useRef } from "react";
import { FailureAlert } from "../components/ui/failure-alert";
import { SubmitButton } from "../components/ui/submit-button";
import { useShownOutcome } from "../lib/shown-outcome";
import { useText } from "../shell/preferences";
import { canRetry, type Failure } from "./failure";
import { MasterPasswordField } from "./master-password-field";
import { useAttempt } from "./use-attempt";
import { inputOf, PASSWORD_ID, useClearedPassword } from "./use-cleared-password";

const ALERT_ID = "unlock-failure";

interface UnlockFormProps {
  email: string;
  /** Why the vault did not open at the sign-in before. */
  failure?: Failure;
}

export function UnlockForm({ email, failure: initialFailure }: UnlockFormProps) {
  const { access: text } = useText();
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const { submit, forget, progress, outcome, failedAttempts } =
    useAttempt<"password">(initialFailure);
  const { faults, failure } = outcome;
  useShownOutcome(form, failedAttempts, ALERT_ID);
  useClearedPassword(form);
  // It is all that the page asks for, and what had the focus before a lock is gone.
  useEffect(() => {
    if (form.current) inputOf(form.current, PASSWORD_ID).focus({ preventScroll: true });
  }, []);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const masterPassword = inputOf(event.currentTarget, PASSWORD_ID).value;
    // The alert with the other button goes away, and this one shows the progress.
    if (event.nativeEvent.submitter !== submitButton.current && failure) {
      submitButton.current?.focus();
    }
    submit({ password: !masterPassword }, (access, onReady) =>
      access.unlock(masterPassword, onReady),
    );
  };

  const isBusy = progress !== undefined;
  const labels = { loading: text.loading, opening: text.locked.unlocking };
  const wrong = text.failures["wrong-master-password"];
  const isWrong = failure === "wrong-master-password";
  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="grid w-full max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-xl"
    >
      {failure && !isWrong && (
        <FailureAlert
          id={ALERT_ID}
          text={text.failures[failure]}
          retry={canRetry(failure) && text.retry}
        />
      )}
      {/* For password managers, which look for the account of a password in the same form. */}
      <input
        type="text"
        autoComplete="username"
        value={email}
        readOnly
        tabIndex={-1}
        aria-hidden
        className="sr-only"
      />
      <MasterPasswordField
        isBusy={isBusy}
        onInput={() => forget("password")}
        error={
          (faults.password && text.faults.masterPassword) ||
          (isWrong && `${wrong.what} ${wrong.next}`)
        }
      />
      <SubmitButton
        ref={submitButton}
        labels={[text.locked.unlock, text.loading, text.locked.unlocking]}
        progress={progress && labels[progress]}
      />
    </form>
  );
}
