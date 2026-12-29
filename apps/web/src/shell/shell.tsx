import type { ReactNode } from "react";
import { Footer } from "./footer";
import { Header } from "./header";
import { MAIN_ID } from "./main-content";
import { PageAnnouncer } from "./page-announcer";
import { useText } from "./preferences";
import { useStoppableMotion } from "./wipe";

/** What stays around every page before sign-in: the header and the footer. */
export function Shell({ children }: { children: ReactNode }) {
  const { shell } = useText();
  useStoppableMotion();
  return (
    // The background of a page fills this box and stays under everything in it.
    <div className="relative isolate flex min-h-dvh flex-col">
      <a
        href={`#${MAIN_ID}`}
        className="sr-only z-50 rounded-zsd-sm bg-ring font-zsd-label-md text-background text-zsd-label-md focus:not-sr-only focus:absolute focus:top-zsd-xs focus:left-zsd-xs focus:flex focus:min-h-(--control-height) focus:items-center focus:px-zsd-md"
      >
        {shell.skipToContent}
      </a>
      <Header />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="mx-auto flex w-full min-w-0 max-w-(--zsd-x-zsd-layout-guest-max) flex-1 flex-col px-zsd-lg py-zsd-xl outline-none zsd-md:p-zsd-section"
      >
        {children}
      </main>
      <Footer />
      <PageAnnouncer />
    </div>
  );
}
