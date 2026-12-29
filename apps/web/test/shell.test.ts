import { describe, expect, it } from "vitest";
import { send } from "./send";

const open = async (headers: Record<string, string> = {}, path = "/") => {
  const response = await send(path, { headers });
  return { status: response.status, html: await response.text() };
};

/** The opening tag of the document, which carries the language and the mode. */
const documentTag = (html: string) => html.match(/<html[^>]*>/)?.[0];

describe("the language of a page", () => {
  it.each([
    ["Russian", "ru-RU,ru;q=0.9,en;q=0.8", "ru", "Исходный код"],
    ["English", "en-US,en;q=0.9", "en", "Source code"],
    ["the one with the greatest weight", "en;q=0.5,ru;q=0.9", "ru", "Исходный код"],
    ["the next one that we have", "kk,ru;q=0.9,en;q=0.8", "ru", "Исходный код"],
    ["not one that the browser refuses", "ru;q=0,en;q=0.1", "en", "Source code"],
    ["English when we have none of them", "de-DE,de;q=0.9", "en", "Source code"],
  ])("comes from the browser: %s", async (_, acceptLanguage, lang, text) => {
    const { html } = await open({ "Accept-Language": acceptLanguage });

    expect(documentTag(html)).toContain(`lang="${lang}"`);
    expect(html).toContain(text);
  });

  it("is English when the browser names none", async () => {
    expect(documentTag((await open()).html)).toContain('lang="en"');
  });

  it("is the remembered one, whatever the browser prefers", async () => {
    const { html } = await open({ "Accept-Language": "en", Cookie: "mode=dark; language=ru" });

    expect(documentTag(html)).toContain('lang="ru"');
    expect(html).toContain("Исходный код");
  });

  it("ignores a remembered language that we do not have", async () => {
    const { html } = await open({ "Accept-Language": "ru", Cookie: "language=de" });

    expect(documentTag(html)).toContain('lang="ru"');
  });
});

describe("the mode of a page", () => {
  it.each(["dark", "light"])("is the remembered one: %s", async (mode) => {
    const { html } = await open({ Cookie: `language=ru; mode=${mode}` });

    expect(documentTag(html)).toContain(`data-mode="${mode}"`);
  });

  it.each<Record<string, string>>([{}, { Cookie: "mode=sepia" }])(
    "follows the system without a choice",
    async (headers) => {
      expect(documentTag((await open(headers)).html)).not.toContain("data-mode");
    },
  );
});

describe("a stored copy of a page", () => {
  it.each([
    ["/", 200],
    ["/licenses", 200],
    ["/nope", 404],
  ])("of %s is not for another choice or another browser language", async (path, status) => {
    const response = await send(path);

    expect(response.status).toBe(status);
    const vary = response.headers.get("Vary")?.toLowerCase().split(/, */);
    expect(vary).toEqual(expect.arrayContaining(["cookie", "accept-language"]));
  });
});

describe("the shell", () => {
  it("links to the source code and to the licenses in the footer", async () => {
    const footer = (await open()).html.match(/<footer.*<\/footer>/s)?.[0];

    expect(footer).toContain('href="https://github.com/WebRunnerDev/credhold"');
    expect(footer).toContain('href="/licenses"');
    expect((await open({}, "/licenses")).status).toBe(200);
  });

  it("marks the current page in the navigation, and no other", async () => {
    const nav = (await open({}, "/licenses")).html.match(/<nav.*?<\/nav>/s)?.[0] ?? "";
    const current = [...nav.matchAll(/<a[^>]*aria-current="page"[^>]*>/g)].map(([tag]) => tag);

    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/licenses"');
  });

  it("stays around the page for an unknown address", async () => {
    const { status, html } = await open({ "Accept-Language": "ru" }, "/nope");

    expect(status).toBe(404);
    expect(html).toContain("Такой страницы нет");
    expect(html).toContain("<footer");
    expect(html).toContain("<title>Такой страницы нет · Credhold</title>");
  });
});
