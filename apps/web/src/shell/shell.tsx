import type { ReactNode } from "react";
import { Footer } from "./footer";
import { Header } from "./header";
import { MAIN_ID } from "./main-content";
import { Navigation } from "./navigation";
import { PageAnnouncer } from "./page-announcer";
import { useText } from "./preferences";

/** What stays around every page: the header, the navigation and the footer. */
export function Shell({ children }: { children: ReactNode }) {
  const { shell } = useText();
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href={`#${MAIN_ID}`}
        className="sr-only z-50 rounded-zsd-sm bg-ring font-zsd-label-md text-background text-zsd-label-md focus:not-sr-only focus:absolute focus:top-zsd-xs focus:left-zsd-xs focus:flex focus:min-h-(--control-height) focus:items-center focus:px-zsd-md"
      >
        {shell.skipToContent}
      </a>
      <Header />
      <div className="flex flex-1">
        <div className="hidden w-(--zsd-x-zsd-layout-nav-width) shrink-0 border-border border-r p-zsd-sm zsd-lg:block">
          <Navigation />
        </div>
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="min-w-0 max-w-(--zsd-x-zsd-layout-content-max) flex-1 p-zsd-lg outline-none zsd-md:p-zsd-xl"
        >
          {children}
        </main>
      </div>
      <Footer />
      <PageAnnouncer />
    </div>
  );
}
