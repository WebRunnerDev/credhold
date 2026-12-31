import type { ReactNode } from "react";
import { Alert } from "./alert";

interface Action {
  label: string;
  isBusy: boolean;
  onClick: () => void;
}

interface FailureAlertProps {
  id: string;
  text: { what: string; next: string };
  /** The label of the button that submits the form again. None if the same request cannot succeed. */
  retry?: string | false;
  /** Other ways out, where submitting again does not help. */
  actions?: Action[];
  /** What to know before taking one of them. */
  children?: ReactNode;
}

const ACTION =
  "flex min-h-(--control-height) cursor-pointer items-center rounded-zsd-sm text-left font-zsd-label-md text-zsd-label-md underline underline-offset-4";

/** Why a form was not accepted. Stands inside the form. */
export function FailureAlert({ id, text, retry, actions = [], children }: FailureAlertProps) {
  return (
    <Alert variant="error" role="alert" id={id}>
      <p>
        <strong className="font-zsd-label-md">{text.what}</strong> {text.next}
      </p>
      {children}
      {retry && (
        <button type="submit" className={ACTION}>
          {retry}
        </button>
      )}
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          aria-disabled={action.isBusy}
          onClick={action.isBusy ? undefined : action.onClick}
          className={ACTION}
        >
          {action.label}
        </button>
      ))}
    </Alert>
  );
}
