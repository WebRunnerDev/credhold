import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { type MouseEvent, useState } from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { ChangingLabel } from "../components/ui/changing-label";
import { focusMainContent } from "./main-content";
import { Page, PageTitle } from "./page";
import { useText } from "./preferences";

export function NotFoundPage() {
  const { pages } = useText();
  return (
    <Page title={pages.notFound.title}>
      <p className="text-muted-foreground">{pages.notFound.details}</p>
      <Button asChild>
        <Link to="/">{pages.toHome}</Link>
      </Button>
    </Page>
  );
}

export function FailedPage({ reset }: ErrorComponentProps) {
  const { pages } = useText();
  const router = useRouter();
  const [isRetrying, setRetrying] = useState(false);
  const retry = async ({ currentTarget: button }: MouseEvent<HTMLButtonElement>) => {
    if (isRetrying) return;
    setRetrying(true);
    await router.invalidate();
    reset();
    // The button is gone, also when the page fails again. Unless the user has moved on, the keyboard
    // goes on from the content.
    const { activeElement } = document;
    if (activeElement === button || activeElement === document.body) focusMainContent();
  };
  return (
    <Page title={pages.failed.title}>
      <Alert variant="error" role="alert">
        {pages.failed.details}
      </Alert>
      <div className="flex flex-wrap gap-zsd-sm">
        <Button onClick={retry} aria-disabled={isRetrying}>
          <ChangingLabel
            labels={[pages.failed.retry, pages.failed.retrying]}
            shown={isRetrying ? pages.failed.retrying : pages.failed.retry}
          />
        </Button>
        <Button asChild variant="secondary">
          <Link to="/">{pages.toHome}</Link>
        </Button>
      </div>
    </Page>
  );
}

/** Shown when the code of a page takes long to arrive. */
export function PendingPage() {
  const { pages } = useText();
  return (
    <>
      <PageTitle>{pages.loading}</PageTitle>
      <p role="status" className="text-muted-foreground">
        {pages.loading}
      </p>
    </>
  );
}
