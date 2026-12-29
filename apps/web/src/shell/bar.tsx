import { Link } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";

/** The header of the page and of the open menu, so that both have the same height and line below. */
export function Bar({ children }: { children: ReactNode }) {
  return (
    <header className="flex items-center gap-zsd-xs border-border border-b px-zsd-xs py-zsd-xs zsd-md:gap-zsd-sm zsd-md:px-zsd-lg">
      {children}
    </header>
  );
}

export function Wordmark({ onSelect }: { onSelect?: (event: MouseEvent) => void }) {
  return (
    <Link
      to="/"
      onClick={onSelect}
      className="mr-auto flex min-h-(--control-height) items-center rounded-zsd-sm px-zsd-sm font-zsd-headline-md text-zsd-headline-md zsd-lg:px-0"
    >
      CREDHOLD
    </Link>
  );
}
