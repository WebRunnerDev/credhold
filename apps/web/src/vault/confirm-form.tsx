import { type SubmitEvent, useRef } from "react";
import { FailureAlert } from "../components/ui/failure-alert";
import { SubmitButton } from "../components/ui/submit-button";
import { nextPaint } from "../lib/next-paint";
import { useShownOutcome } from "../lib/shown-outcome";
import { MasterPasswordField } from "../session/master-password-field";
import { useAttempt } from "../session/use-attempt";
import { inputOf, PASSWORD_ID, useClearedPassword } from "../session/use-cleared-password";
import { useText } from "../shell/preferences";

const ALERT_ID = "confirm-failure";

/** In place of the fields of a record whose owner wants the master password asked again. */
export function ConfirmForm({ onConfirmed }: { onConfirmed: () => void }) {
  const { access, records } = useText();
  const { confirm: text } = records;
  const form = useRef<HTMLFormElement>(null);
  const { submit, forget, progress, outcome, failedAttempts } = useAttempt<"password">();
  const { faults, failure } = outcome;
  useShownOutcome(form, failedAttempts, ALERT_ID);
  useClearedPassword(form);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const masterPassword = inputOf(event.currentTarget, PASSWORD_ID).value;
    submit({ password: !masterPassword }, async (vaultAccess) => {
      const answer = await vaultAccess.confirm(masterPassword, nextPaint);
      if (answer === "confirmed") onConfirmed();
      return answer === "confirmed" || answer === "stopped" ? undefined : answer;
    });
  };

  const wrong = access.failures["wrong-master-password"];
  const isWrong = failure === "wrong-master-password";
  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="grid w-full max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-lg"
    >
      <div className="grid gap-zsd-xs">
        <h3 className="font-zsd-label-md text-zsd-label-md">{text.title}</h3>
        <p className="text-muted-foreground">{text.about}</p>
      </div>
      {failure && !isWrong && (
        <FailureAlert id={ALERT_ID} text={text.failed} retry={access.retry} />
      )}
      <MasterPasswordField
        isBusy={progress !== undefined}
        onInput={() => forget("password")}
        error={
          (faults.password && access.faults.masterPassword) ||
          (isWrong && `${wrong.what} ${wrong.next}`)
        }
      />
      <SubmitButton
        ref={null}
        labels={[text.submit, text.checking]}
        progress={progress && text.checking}
      />
    </form>
  );
}
