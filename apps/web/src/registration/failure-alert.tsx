import { Alert } from "../components/ui/alert";
import { useText } from "../shell/preferences";
import type { Failure } from "./use-registration";

interface FailureAlertProps {
  id: string;
  failure: Failure;
  /** Whether the same request may succeed the next time. */
  canRetry: boolean;
}

/** Why the account was not created. Stands inside the form, which its button submits again. */
export function FailureAlert({ id, failure, canRetry }: FailureAlertProps) {
  const { registration: text } = useText();
  const { what, next } = text.failures[failure];
  return (
    <Alert variant="error" role="alert" id={id}>
      <p>
        <strong className="font-zsd-label-md">{what}</strong> {next}
      </p>
      {canRetry && (
        <button
          type="submit"
          className="flex min-h-(--control-height) cursor-pointer items-center rounded-zsd-sm font-zsd-label-md text-zsd-label-md underline underline-offset-4"
        >
          {text.retry}
        </button>
      )}
    </Alert>
  );
}
