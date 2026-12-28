import { expect } from "vitest";

const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1];

/** What a browser loads for a page at once: links to other pages are left out. */
const linksInHtml = (text: string) =>
  [...text.matchAll(/<(?:link|script|img)\b[^>]*>/g)].map(
    ([tag]) => attribute(tag, "href") ?? attribute(tag, "src"),
  );

const linksInCss = (text: string) => [
  ...[...text.matchAll(/url\(["']?([^"')]+)/g)].map(([, link]) => link),
  ...[...text.matchAll(/@import\s+["']([^"']+)/g)].map(([, link]) => link),
];

/**
 * With `import("…")`, which a page may call as soon as it opens. The entry is the exception: there it
 * is how the code of the other pages loads when the user goes to them.
 */
const linksInScript = (text: string, isEntry: boolean) => {
  const lazy = isEntry ? "" : "|\\bimport\\(";
  const pattern = new RegExp(`(?:\\bfrom|\\bimport${lazy})\\s*["'\`](\\.[^"'\`]+)["'\`]`, "g");
  return [...text.matchAll(pattern)].map(([, link]) => link);
};

const linksIn = ({ url, type, text }: LoadedFile, page: string) => {
  if (type.includes("html")) return linksInHtml(text);
  if (type.includes("css")) return linksInCss(text);
  const isEntry = page.includes(`src="${new URL(url).pathname}"`);
  return type.includes("javascript") ? linksInScript(text, isEntry) : [];
};

export interface LoadedFile {
  url: string;
  type: string;
  text: string;
}

/** Loads a page as a browser does. Fails if a file is missing or comes from another domain. */
export async function loadPage(page: string): Promise<LoadedFile[]> {
  const { origin } = new URL(page);
  const seen = new Map<string, LoadedFile>();
  const pending = [page];
  for (let url = pending.pop(); url; url = pending.pop()) {
    if (seen.has(url)) continue;
    expect(new URL(url).origin, url).toBe(origin);
    const answer = await fetch(url);
    expect(answer.status, url).toBe(200);
    const type = answer.headers.get("Content-Type") ?? "";
    const file = { url, type, text: await answer.text() };
    seen.set(url, file);
    for (const link of linksIn(file, seen.get(page)?.text ?? "")) {
      if (link && !link.startsWith("data:")) pending.push(new URL(link, url).href);
    }
  }
  return [...seen.values()];
}
