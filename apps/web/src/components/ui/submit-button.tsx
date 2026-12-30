import { type Ref, useEffect, useState } from "react";
import { Button } from "./button";
import { ChangingLabel } from "./changing-label";

interface SubmitButtonProps {
  ref: Ref<HTMLButtonElement>;
  /** The label at rest and every label of the work. */
  labels: string[];
  /** What is being done now, one of the labels. */
  progress: string | undefined;
}

/** The main action of a form, which tells how its work goes. */
export function SubmitButton({ ref, labels, progress }: SubmitButtonProps) {
  const [isLoaded, setLoaded] = useState(false);
  useEffect(() => setLoaded(true), []);
  return (
    <>
      <Button
        ref={ref}
        // Until then the browser would send the form itself, which reloads the page.
        type={isLoaded ? "submit" : "button"}
        aria-disabled={progress !== undefined}
        className="min-h-zsd-control-height-touch"
      >
        <ChangingLabel labels={labels} shown={progress ?? labels[0] ?? ""} />
      </Button>
      <p role="status" className="sr-only">
        {progress}
      </p>
    </>
  );
}
