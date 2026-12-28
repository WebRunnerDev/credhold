import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { Button } from "../components/ui/button";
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
  const retry = async () => {
    await router.invalidate();
    reset();
  };
  return (
    <Page title={pages.failed.title}>
      <p role="alert" className="w-full bg-destructive p-zsd-md text-zsd-on-error">
        {pages.failed.details}
      </p>
      <div className="flex flex-wrap gap-zsd-sm">
        <Button onClick={retry}>{pages.failed.retry}</Button>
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
