import { describe, expect, it } from "vitest";
import { loadPage } from "./loaded-files";
import { startServer } from "./server";

const server = startServer();

describe("a page of the shell", () => {
  it.each(["/", "/licenses"])("%s has no encryption module in the code it loads", async (path) => {
    const files = await loadPage(server.url() + path);
    const scripts = files.filter(({ type }) => type.includes("javascript"));

    // The entry and the code of the page itself, so the search below looks at something.
    expect(scripts.length).toBeGreaterThan(1);
    const withWasm = files.filter(
      ({ type, text }) => type.includes("wasm") || text.includes(".wasm"),
    );
    expect(withWasm.map(({ url }) => url)).toEqual([]);
  });
});
