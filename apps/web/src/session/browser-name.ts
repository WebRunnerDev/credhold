import type { DeviceInfo } from "../vault-client/server";

/** By a word of the User-Agent header. The first match counts: most browsers also name others. */
const BROWSERS: [RegExp, name: string, type: number][] = [
  [/\bEdg(?:A|iOS)?\//, "Edge", 12],
  [/\bOPR\//, "Opera", 11],
  [/\bVivaldi\//, "Vivaldi", 18],
  [/\b(?:Firefox|FxiOS)\//, "Firefox", 10],
  [/\b(?:Chrome|CriOS)\//, "Chrome", 9],
  [/\bSafari\//, "Safari", 17],
];

/** The browser as it stands in the list of devices, with its number of the DeviceType enum. */
export function describeBrowser(userAgent: string): Omit<DeviceInfo, "identifier"> {
  const [, name, type] = BROWSERS.find(([word]) => word.test(userAgent)) ?? [];
  return { name: name ?? "Browser", type: type ?? 14 };
}
