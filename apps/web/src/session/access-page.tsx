import type { ReactNode } from "react";
import { Background } from "../background/background";
import { Headline } from "../shell/headline";
import { FORM_PAGE_LAYOUT, Page, PageTitle } from "../shell/page";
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

/** Looks like registration: the title and a text on the left, the form on the right. */
export function AccessPage({ title, headline = [title], about, children }: AccessPageProps) {
  return (
    <Page
      title={title}
      headline={<Headline lines={headline} size="page" />}
      className={FORM_PAGE_LAYOUT}
    >
      <Background of="access" />
      <div
        data-quiet
        className="grid max-w-(--zsd-x-zsd-layout-form-max) animate-appear justify-items-start gap-zsd-lg self-start [animation-delay:180ms]"
      >
        {about}
      </div>
      <div
        data-quiet
        className="grid w-full max-w-(--zsd-x-zsd-layout-form-max) animate-appear gap-zsd-xl self-start [animation-delay:240ms] zsd-lg:col-start-2 zsd-lg:row-span-2 zsd-lg:row-start-1"
      >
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
