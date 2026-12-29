import type { ReactNode } from "react";
import { Footer } from "./footer";
import { Header } from "./header";
import { MAIN_ID } from "./main-content";

/** What stands around a page while the vault is not open: the header and the footer. */
export function GuestFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="mx-auto flex w-full min-w-0 max-w-(--zsd-x-zsd-layout-guest-max) flex-1 flex-col px-zsd-lg py-zsd-xl outline-none zsd-md:p-zsd-section"
      >
        {children}
      </main>
      <Footer />
    </>
  );
}
