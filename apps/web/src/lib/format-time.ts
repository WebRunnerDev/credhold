import type { Language } from "../i18n/languages";

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** A moment in the time zone of the browser: 2026-12-21 18:42, or 21.12.2026 18:42 in Russian. */
export function formatTime(moment: string, language: Language): string {
  const time = new Date(moment);
  if (Number.isNaN(time.getTime())) return moment;
  const date = [
    String(time.getFullYear()),
    twoDigits(time.getMonth() + 1),
    twoDigits(time.getDate()),
  ];
  const day = language === "ru" ? date.reverse().join(".") : date.join("-");
  return `${day} ${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`;
}
