import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../components/ui/button";
import { SOURCE_CODE } from "../shell/links";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";

export const Route = createFileRoute("/")({ component: HomePage });

function HomePage() {
  const { pages, registration } = useText();
  const { home } = pages;
  return (
    <Page title={home.title}>
      <p>{home.about}</p>
      <section className="grid justify-items-start gap-zsd-sm">
        <h2 className="font-zsd-headline-md text-zsd-headline-md">{home.notReady}</h2>
        <p className="text-muted-foreground">{home.notReadyDetails}</p>
        <Button asChild>
          <Link to="/register">{registration.create}</Link>
        </Button>
        <a
          href={SOURCE_CODE}
          rel="noreferrer"
          className="flex min-h-(--control-height) items-center rounded-zsd-sm underline underline-offset-4"
        >
          {home.followWork}
        </a>
      </section>
    </Page>
  );
}
