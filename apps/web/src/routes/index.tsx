import { createFileRoute, Link } from "@tanstack/react-router";
import { Background } from "../background/background";
import { Button } from "../components/ui/button";
import { Headline } from "../shell/headline";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";
import { serverAddress } from "../shell/server-address";

export const Route = createFileRoute("/")({ component: HomePage });

function HomePage() {
  const { pages, registration, access } = useText();
  const { home } = pages;
  return (
    <Page
      title={home.title}
      headline={
        <div className="zsd-lg:col-span-2">
          <Headline lines={home.headline} size="home" />
        </div>
      }
      className="grid flex-1 content-start gap-x-zsd-section gap-y-zsd-xl zsd-lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] zsd-lg:content-end"
    >
      <Background of="home" />
      <div className="grid content-start justify-items-start gap-zsd-xl">
        <p
          data-quiet
          className="max-w-(--zsd-x-zsd-layout-record-form-max) animate-appear font-zsd-body-lg text-muted-foreground text-zsd-body-lg [animation-delay:260ms]"
        >
          {home.about}
        </p>
        <div
          data-quiet
          className="flex animate-appear flex-wrap gap-zsd-sm [animation-delay:300ms]"
        >
          <Button asChild className="min-h-zsd-control-height-touch px-zsd-xl">
            <Link to="/register">{registration.create}</Link>
          </Button>
          <Button asChild variant="secondary" className="min-h-zsd-control-height-touch px-zsd-xl">
            <Link to="/sign-in">{access.signIn}</Link>
          </Button>
        </div>
      </div>
      <Terminal label={home.terminal} />
    </Page>
  );
}

function Terminal({ label }: { label: string }) {
  const commands = [`bw config server ${serverAddress()}`, "bw login", "bw list items"];
  return (
    <figure
      data-quiet
      className="grid min-w-0 animate-appear gap-zsd-md rounded-zsd-sm bg-muted p-zsd-xl [animation-delay:340ms] zsd-lg:self-end"
    >
      <figcaption className="font-zsd-label-mono text-muted-foreground text-zsd-label-mono uppercase">
        {label}
      </figcaption>
      {/* A long address scrolls here, also with the keyboard. */}
      <section
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to take the focus
        tabIndex={0}
        className="overflow-x-auto"
      >
        <pre className="grid gap-zsd-xs font-zsd-data-md text-zsd-data-md">
          {commands.map((command) => (
            <code key={command}>
              <span aria-hidden className="select-none text-muted-foreground">
                ${" "}
              </span>
              {command}
            </code>
          ))}
        </pre>
      </section>
    </figure>
  );
}
