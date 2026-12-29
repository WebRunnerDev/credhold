import styles from "@credhold/design/styles.css?url";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { PreferencesProvider, usePreferences } from "../shell/preferences";
import { Shell } from "../shell/shell";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [{ rel: "stylesheet", href: styles }],
  }),
  // The page depends on both. Without this the browser shows its stored copy on Back, in the language
  // and the mode from before the user chose others.
  headers: () => ({ Vary: "Cookie, Accept-Language" }),
  // The shell is part of the document, so it also stays around the error and not-found pages.
  shellComponent: ({ children }) => (
    <PreferencesProvider>
      <RootDocument>{children}</RootDocument>
    </PreferencesProvider>
  ),
  component: Outlet,
});

function RootDocument({ children }: { children: ReactNode }) {
  const { language, mode } = usePreferences();
  return (
    <html lang={language} data-mode={mode === "system" ? undefined : mode}>
      <head>
        <HeadContent />
      </head>
      <body>
        <Shell>{children}</Shell>
        <Scripts />
      </body>
    </html>
  );
}
