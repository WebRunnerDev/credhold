import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { useText } from "../shell/preferences";

/** Says how to use the account. The site itself does not create records yet. */
export function AccountCreated({ email }: { email: string }) {
  const { registration, access } = useText();
  const { created } = registration;
  const result = useRef<HTMLDivElement>(null);
  // The form is gone, and the keyboard and a screen reader go on from here.
  useEffect(() => {
    scrollTo(0, 0);
    result.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      data-quiet
      className="grid w-full max-w-(--zsd-x-zsd-layout-record-form-max) animate-appear gap-zsd-xl [animation-delay:240ms]"
    >
      <Alert variant="success" ref={result} tabIndex={-1}>
        <p>{created.details(email)}</p>
      </Alert>
      <Button asChild className="min-h-zsd-control-height-touch justify-self-start px-zsd-xl">
        <Link to="/sign-in">{access.signIn}</Link>
      </Button>
      <section className="grid gap-zsd-lg">
        <h2 className="font-zsd-headline-md text-zsd-headline-md">{created.howTo}</h2>
        <p>{created.notHere}</p>
        <ol className="grid list-inside list-decimal gap-zsd-md">
          <li>{created.steps.open}</li>
          <li>
            {created.steps.server}
            <code className="wrap-anywhere mt-zsd-sm block rounded-zsd-sm bg-muted p-zsd-md font-zsd-data-md text-zsd-data-md">
              {location.origin}
            </code>
          </li>
          <li>{created.steps.signIn}</li>
        </ol>
      </section>
    </div>
  );
}
