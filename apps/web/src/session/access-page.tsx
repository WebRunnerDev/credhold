import type { ReactNode } from "react";
import { Headline } from "../shell/headline";
import { Page, PageTitle } from "../shell/page";
import { useText } from "../shell/preferences";

interface AccessPageProps {
  title: string;
  /** The title in lines that fit the page. */
  headline?: string[];
  /** Under the title. */
  about: ReactNode;
  /** The form. */
  children: ReactNode;
}

/** The layout of registration: the title and a text on the left, the form on the right. */
export function AccessPage({ title, headline = [title], about, children }: AccessPageProps) {
  return (
    <Page
      title={title}
      headline={<Headline lines={headline} size="page" />}
      className="grid gap-x-zsd-section gap-y-zsd-xl zsd-lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] zsd-lg:grid-rows-[auto_1fr]"
    >
      <div className="grid max-w-(--zsd-x-zsd-layout-form-max) animate-appear content-start justify-items-start gap-zsd-lg [animation-delay:180ms]">
        {about}
      </div>
      <div className="grid animate-appear content-start gap-zsd-xl [animation-delay:240ms] zsd-lg:col-start-2 zsd-lg:row-span-2 zsd-lg:row-start-1">
        {children}
      </div>
    </Page>
  );
}

/** Shown until the browser can tell whether somebody is signed in, and on the way to another page. */
export function OpeningPage() {
  const { access } = useText();
  return (
    <>
      <PageTitle>{access.opening}</PageTitle>
      <p role="status" className="text-muted-foreground">
        {access.opening}
      </p>
    </>
  );
}
