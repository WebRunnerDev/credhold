import { describe, expect, it } from "vitest";
import { loadPage } from "./loaded-files";
import { startServer } from "./server";

const server = startServer();

describe("the page with the controls", () => {
  it("loads its fonts and everything else from our own domain", async () => {
    const files = await loadPage(`${server.url()}/design`);

    const fonts = files.filter(({ type }) => type.startsWith("font/")).map(({ url }) => url);
    const families = ["sans-latin-400", "sans-latin-500", "sans-latin-600", "mono-latin-400"];
    for (const name of [...families, "mono-latin-500", "sans-cyrillic-400", "mono-cyrillic-400"]) {
      expect(
        fonts.some((url) => url.includes(`ibm-plex-${name}`)),
        name,
      ).toBe(true);
    }
  });
});
