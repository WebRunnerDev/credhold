import { describe, expect, it } from "vitest";
import { startServer } from "./server";

const server = startServer();

/** The addresses that a browser would load for a page or a stylesheet. */
const linksIn = (text: string) => [
  ...[...text.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, link]) => String(link)),
  ...[...text.matchAll(/url\(["']?([^"')]+)/g)].map(([, link]) => String(link)),
  ...[...text.matchAll(/@import\s+["']([^"']+)/g)].map(([, link]) => String(link)),
];

describe("the page with the controls", () => {
  it("loads its fonts and everything else from our own domain", async () => {
    const origin = server.url();
    const page = `${origin}/design`;
    const seen = new Map<string, string>();
    const pending = [page];
    for (let url = pending.pop(); url; url = pending.pop()) {
      if (seen.has(url)) continue;
      expect(new URL(url).origin, url).toBe(origin);
      const answer = await fetch(url);
      expect(answer.status, url).toBe(200);
      const type = answer.headers.get("Content-Type") ?? "";
      seen.set(url, type);
      if (/html|css/.test(type)) {
        const links = linksIn(await answer.text()).filter((link) => !link.startsWith("data:"));
        pending.push(...links.map((link) => new URL(link, url).href));
      }
    }

    const fonts = [...seen].filter(([, type]) => type.startsWith("font/")).map(([url]) => url);
    const families = ["sans-latin-400", "sans-latin-500", "sans-latin-600", "mono-latin-400"];
    for (const name of [...families, "mono-latin-500", "sans-cyrillic-400", "mono-cyrillic-400"]) {
      expect(
        fonts.some((url) => url.includes(`ibm-plex-${name}`)),
        name,
      ).toBe(true);
    }
  });
});
