import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import { type SubmitEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { ChangingLabel } from "../components/ui/changing-label";
import { CheckboxField } from "../components/ui/checkbox-field";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { SECRET_INPUT, TextField } from "../components/ui/text-field";
import { animate } from "../lib/motion";
import { useText } from "../shell/preferences";
import { lengthOf } from "../vault-client/new-password";
import type { FormValues } from "./check-form";
import { isAboutEmail } from "./failure";
import { FailureAlert } from "./failure-alert";
import type { useRegistration } from "./use-registration";

const ALERT_ID = "registration-failure";

/** The fields keep their own values: what was typed before the code of the page came is not lost. */
function readForm(form: HTMLFormElement): FormValues {
  const input = (id: string) => form.elements.namedItem(id) as HTMLInputElement;
  return {
    email: input("email").value,
    name: input("name").value,
    masterPassword: input("master-password").value,
    repeatedPassword: input("repeated-password").value,
    isWarningConfirmed: input("warning-confirmed").checked,
  };
}

export function RegistrationForm({ work }: { work: ReturnType<typeof useRegistration> }) {
  const { registration: text } = useText();
  const { submit, judge, canJudge, forget, progress, outcome, attempts, verdict } = work;
  const { faults, failure } = outcome;
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const [isLoaded, setLoaded] = useState(false);
  const [isRevealed, setRevealed] = useState(false);
  const [shortLength, setShortLength] = useState(0);
  useEffect(() => setLoaded(true), []);
  useShownOutcome(form, attempts);

  const judgeForm = useEffectEvent(() => {
    if (form.current) judge(readForm(form.current));
  });
  // For a password typed before the encryption was there.
  useEffect(() => {
    if (canJudge) judgeForm();
  }, [canJudge]);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = readForm(event.currentTarget);
    setRevealed(false);
    setShortLength(lengthOf(values.masterPassword));
    // The alert with the other button goes away, and this one shows the progress.
    if (event.nativeEvent.submitter !== submitButton.current && failure) {
      submitButton.current?.focus();
    }
    submit(values);
  };
  const onInput = (field: keyof FormValues) => () => {
    forget(field);
    if (form.current && field !== "repeatedPassword") judge(readForm(form.current));
  };

  const isBusy = progress !== undefined;
  const label = progress ? text[progress] : text.create;
  const isEmailRefused = isAboutEmail(failure);
  const secret = {
    type: isRevealed ? "text" : "password",
    autoComplete: "new-password",
    // A revealed password is a text to the browser, and some send texts away to check the spelling.
    spellCheck: false,
    autoCapitalize: "none",
    autoCorrect: "off",
    className: SECRET_INPUT,
    readOnly: isBusy,
    required: true,
  };
  const { masterPassword } = faults;
  const passwordError =
    masterPassword === "too-short"
      ? text.faults.masterPassword["too-short"](shortLength)
      : masterPassword && text.faults.masterPassword[masterPassword];
  const passwordHelp = {
    "too-short": text.passwordHelp,
    "easy-to-guess": text.faults.masterPassword["easy-to-guess"],
    good: text.passwordGood,
  }[verdict ?? "too-short"];

  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="grid w-full max-w-(--zsd-x-zsd-layout-form-max) gap-zsd-xl"
    >
      <p className="text-muted-foreground">{text.allowlist}</p>
      {failure && <FailureAlert id={ALERT_ID} failure={failure} canRetry={!isEmailRefused} />}
      <div className="grid gap-zsd-lg">
        <TextField
          id="email"
          label={text.email}
          type="email"
          // The name of the account for a password manager, which would not save "email" as one.
          autoComplete="username"
          spellCheck={false}
          required
          readOnly={isBusy}
          onInput={onInput("email")}
          error={faults.email && text.faults.email[faults.email]}
          errorElsewhere={isEmailRefused && ALERT_ID}
        />
        <TextField
          id="name"
          label={text.name}
          autoComplete="name"
          readOnly={isBusy}
          onInput={onInput("name")}
          error={faults.name && text.faults.name[faults.name]}
        />
      </div>
      <div className="grid gap-zsd-lg">
        <Alert variant="warning" role="note">
          <p>
            <strong className="font-zsd-label-md">{text.warning}</strong> {text.warningDetails}
          </p>
        </Alert>
        <TextField
          id="master-password"
          label={text.masterPassword}
          {...secret}
          onInput={onInput("masterPassword")}
          help={passwordHelp}
          error={passwordError}
          action={
            <IconButton
              label={isRevealed ? text.hidePassword : text.showPassword}
              onClick={() => setRevealed(!isRevealed)}
            >
              <Icon of={isRevealed ? EyeOff : Eye} />
            </IconButton>
          }
        />
        <TextField
          id="repeated-password"
          label={text.repeatedPassword}
          {...secret}
          onInput={onInput("repeatedPassword")}
          error={faults.repeatedPassword && text.faults.repeatedPassword}
        />
        <CheckboxField
          id="warning-confirmed"
          label={text.confirmWarning}
          required
          onInput={onInput("isWarningConfirmed")}
          error={faults.isWarningConfirmed && text.faults.isWarningConfirmed}
        />
      </div>
      <Button
        ref={submitButton}
        // Until then the browser would send the form itself, which reloads the page.
        type={isLoaded ? "submit" : "button"}
        aria-disabled={isBusy}
        className="justify-self-start"
      >
        <ChangingLabel labels={[text.create, text.loading, text.creating]} shown={label} />
      </Button>
      <p role="status" className="sr-only">
        {isBusy && label}
      </p>
    </form>
  );
}

/** After an attempt that failed, takes the user to the reason, and moves what has to be corrected. */
function useShownOutcome(form: { current: HTMLFormElement | null }, attempts: number) {
  useEffect(() => {
    if (attempts === 0 || !form.current) return;
    const alert = document.getElementById(ALERT_ID);
    const invalid = form.current.querySelector<HTMLElement>("[aria-invalid=true]");
    alert?.scrollIntoView({ block: "nearest" });
    const target = invalid ?? alert?.querySelector("button");
    target?.focus({ preventScroll: Boolean(alert) });
    for (const element of form.current.querySelectorAll("[aria-invalid=true], [data-error]")) {
      animate(element, [{ transform: "translateX(-6px)" }, { transform: "none" }], "base");
    }
  }, [form, attempts]);
}
