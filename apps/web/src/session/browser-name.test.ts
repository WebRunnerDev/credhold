import { expect, it } from "vitest";
import { describeBrowser } from "./browser-name";

const CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";

// The numbers are those of DeviceType in the Bitwarden server.
it.each([
  [`${CHROME} Safari/537.36`, "Chrome", 9],
  [`${CHROME} Safari/537.36 Edg/140.0.0.0`, "Edge", 12],
  [`${CHROME} Safari/537.36 OPR/120.0.0.0`, "Opera", 11],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox", 10],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    "Safari",
    17,
  ],
  ["curl/8.0", "Browser", 14],
])("names the browser of %s", (userAgent, name, type) => {
  expect(describeBrowser(userAgent)).toEqual({ name, type });
});
