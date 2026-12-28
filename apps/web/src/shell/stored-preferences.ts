import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { isLanguage, type Language, preferredLanguage } from "../i18n/languages";

export const MODES = ["system", "light", "dark"] as const;
export type Mode = (typeof MODES)[number];

export interface Preferences {
  language: Language;
  mode: Mode;
}

const YEAR_IN_SECONDS = 31_536_000;

const isMode = (value: unknown): value is Mode => MODES.some((mode) => mode === value);

const cookieIn = (header: string, name: string) =>
  header
    .split(";")
    .map((pair) => pair.trim().split("="))
    .find(([key]) => key === name)?.[1];

/**
 * The server takes the preferences from the request. The browser takes them from the document that
 * the server sent, so the first render in the browser gives the same page.
 */
export const readPreferences = createIsomorphicFn()
  .server((): Preferences => {
    const cookies = getRequestHeader("Cookie") ?? "";
    const language = cookieIn(cookies, "language");
    const mode = cookieIn(cookies, "mode");
    return {
      language: isLanguage(language)
        ? language
        : preferredLanguage(getRequestHeader("Accept-Language")),
      mode: isMode(mode) ? mode : "system",
    };
  })
  .client((): Preferences => {
    const { lang, dataset } = document.documentElement;
    return {
      language: isLanguage(lang) ? lang : "en",
      mode: isMode(dataset.mode) ? dataset.mode : "system",
    };
  });

/** A cookie and not localStorage: the server has to know the choice to send the right page. */
export function rememberPreference(name: keyof Preferences, value: string) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is asynchronous, and a reload right after the choice would lose it
  document.cookie = `${name}=${value}; Path=/; Max-Age=${YEAR_IN_SECONDS}; SameSite=Lax${secure}`;
}
