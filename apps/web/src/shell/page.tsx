import type { ReactNode } from "react";

/** What the browser tab shows. The document has no other title, so every state of a page needs it. */
export function PageTitle({ children }: { children: string }) {
  return <title>{`${children} · Credhold`}</title>;
}

/** The content of a page: its title, for the tab as well, and what is under it. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid max-w-(--zsd-x-zsd-layout-prose-max) justify-items-start gap-zsd-xl">
      <PageTitle>{title}</PageTitle>
      <h1 className="wrap-anywhere font-zsd-headline-lg text-zsd-headline-lg">{title}</h1>
      {children}
    </div>
  );
}
