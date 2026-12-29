import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { usePreferences } from "./preferences";

/** Tells a screen reader which page has opened: after a click on a link the focus stays on it. */
export function PageAnnouncer() {
  const router = useRouter();
  const { language } = usePreferences();
  const [opened, setOpened] = useState({ title: "", language });

  useEffect(
    () =>
      router.subscribe("onRendered", ({ pathChanged }) => {
        if (pathChanged) setOpened({ title: document.title, language });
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
