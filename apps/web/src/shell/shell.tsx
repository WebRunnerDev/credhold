import { useMatches } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { GuestFrame } from "./guest-frame";
import { MAIN_ID } from "./main-content";
import { PageAnnouncer } from "./page-announcer";
import { useText } from "./preferences";
import { useStoppableMotion } from "./wipe";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** The page brings what stands around it, with the main region, in every state it has. */
    hasOwnFrame?: boolean;
  }
}

/** What stays around every page. */
export function Shell({ children }: { children: ReactNode }) {
  const { shell } = useText();
  useStoppableMotion();
  const hasOwnFrame = useMatches({
    select: (matches) => matches.some(({ staticData }) => staticData.hasOwnFrame),
  });
  return (
    // The background of a page fills this box and stays under everything in it.
    <div className="relative isolate flex min-h-dvh flex-col">
      <a
        href={`#${MAIN_ID}`}
        className="sr-only z-50 rounded-zsd-sm bg-ring font-zsd-label-md text-background text-zsd-label-md focus:not-sr-only focus:absolute focus:top-zsd-xs focus:left-zsd-xs focus:flex focus:min-h-(--control-height) focus:items-center focus:px-zsd-md"
      >
        {shell.skipToContent}
      </a>
      {hasOwnFrame ? children : <GuestFrame>{children}</GuestFrame>}
      <PageAnnouncer />
    </div>
  );
}
