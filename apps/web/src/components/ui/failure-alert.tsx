import { Alert } from "./alert";

interface FailureAlertProps {
  id: string;
  text: { what: string; next: string };
  /** The label of the button that submits the form again. None if the same request cannot succeed. */
  retry?: string | false;
  /** Another way out, where submitting again does not help. */
  action?: { label: string; isBusy: boolean; onClick: () => void };
}

const ACTION =
  "flex min-h-(--control-height) cursor-pointer items-center rounded-zsd-sm text-left font-zsd-label-md text-zsd-label-md underline underline-offset-4";

/** Why a form was not accepted. Stands inside the form. */
export function FailureAlert({ id, text, retry, action }: FailureAlertProps) {
  return (
    <Alert variant="error" role="alert" id={id}>
      <p>
        <strong className="font-zsd-label-md">{text.what}</strong> {text.next}
      </p>
      {retry && (
        <button type="submit" className={ACTION}>
          {retry}
        </button>
      )}
      {action && (
        <button
          type="button"
          aria-disabled={action.isBusy}
          onClick={action.isBusy ? undefined : action.onClick}
          className={ACTION}
        >
          {action.label}
        </button>
      )}
    </Alert>
  );
}
