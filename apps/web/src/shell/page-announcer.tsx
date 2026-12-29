import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { focusMainContent } from "./main-content";
import { usePreferences } from "./preferences";

/**
 * Tells a screen reader which page has opened: after a click on a link of the header or the footer
 * the focus stays on it. If what had the focus is gone with the old page, the keyboard goes on from
 * the content of the new one.
 */
export function PageAnnouncer() {
  const router = useRouter();
  const { language } = usePreferences();
  const [opened, setOpened] = useState({ title: "", language });

  useEffect(
    () =>
      router.subscribe("onRendered", ({ pathChanged }) => {
        if (!pathChanged) return;
        setOpened({ title: document.title, language });
        // Where the page is scrolled to is up to the router.
        if (document.activeElement === document.body) focusMainContent({ preventScroll: true });
      }),
    [router, language],
  );

  return (
    <p aria-live="polite" className="sr-only">
      {/* A title in the language before the switch would be read with the wrong voice. */}
      {opened.language === language && opened.title}
    </p>
  );
}
