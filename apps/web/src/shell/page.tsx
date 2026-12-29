import type { ReactNode } from "react";

/** What the browser tab shows. The document has no other title, so every state of a page needs it. */
export function PageTitle({ children }: { children: string }) {
  return <title>{`${children} · Credhold`}</title>;
}

interface PageProps {
  title: string;
  /** In place of the title of an ordinary page. */
  headline?: ReactNode;
  /** The layout, in place of one column for reading. */
  className?: string;
  children: ReactNode;
}

/** The content of a page: its title, for the tab as well, and what is under it. */
export function Page({
  title,
  headline = <h1 className="wrap-anywhere font-zsd-headline-lg text-zsd-headline-lg">{title}</h1>,
  className = "grid max-w-(--zsd-x-zsd-layout-prose-max) justify-items-start gap-zsd-xl",
  children,
}: PageProps) {
  return (
    <div className={className}>
      <PageTitle>{title}</PageTitle>
      {headline}
      {children}
    </div>
  );
}
