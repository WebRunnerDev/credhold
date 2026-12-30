import { type SubmitEvent, useRef } from "react";
import { FailureAlert } from "../components/ui/failure-alert";
import { SubmitButton } from "../components/ui/submit-button";
import { TextField } from "../components/ui/text-field";
import { useShownOutcome } from "../lib/shown-outcome";
import { useText } from "../shell/preferences";
import { canRetry } from "./failure";
import { MasterPasswordField } from "./master-password-field";
import { useAttempt } from "./use-attempt";
import { inputOf, PASSWORD_ID, useClearedPassword } from "./use-cleared-password";

const ALERT_ID = "sign-in-failure";
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** `email` is filled in when it is known whose session has ended. */
export function SignInForm({ email = "" }: { email?: string }) {
  const { access: text } = useText();
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const { submit, forget, progress, outcome, failedAttempts } = useAttempt<"email" | "password">();
  const { faults, failure } = outcome;
  useShownOutcome(form, failedAttempts, ALERT_ID);
  useClearedPassword(form);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The fields keep their own values: what was typed before the code of the page came is not lost.
    const credentials = {
      email: inputOf(event.currentTarget, "email").value.trim(),
      masterPassword: inputOf(event.currentTarget, PASSWORD_ID).value,
    };
    // The alert with the other button goes away, and this one shows the progress.
    if (event.nativeEvent.submitter !== submitButton.current && failure) {
      submitButton.current?.focus();
    }
    submit(
      { email: !EMAIL.test(credentials.email), password: !credentials.masterPassword },
      (access, onReady) => access.signIn(credentials, onReady),
    );
  };

  const isBusy = progress !== undefined;
  const labels = { loading: text.loading, opening: text.signingIn };
  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="grid w-full max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-xl"
    >
      {failure && (
        <FailureAlert
          id={ALERT_ID}
          text={text.failures[failure]}
          retry={canRetry(failure) && text.retry}
        />
      )}
      <div className="grid gap-zsd-lg">
        <TextField
          id="email"
          label={text.email}
          type="email"
          autoComplete="username"
          spellCheck={false}
          required
          readOnly={isBusy}
          defaultValue={email}
          onInput={() => forget("email")}
          error={faults.email && text.faults.email}
        />
        <MasterPasswordField
          isBusy={isBusy}
          onInput={() => forget("password")}
          error={faults.password && text.faults.masterPassword}
          errorElsewhere={failure === "wrong-email-or-password" && ALERT_ID}
        />
      </div>
      <SubmitButton
        ref={submitButton}
        labels={[text.signIn, text.loading, text.signingIn]}
        progress={progress && labels[progress]}
      />
    </form>
  );
}
