import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { __unstable__loadDesignSystem as loadDesignSystem } from "@tailwindcss/node";
import { STYLES_FILE } from "./paths";

// Everything between quotes, over several lines too. A class cannot be written any other way.
const STRINGS = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|=\s*"[^"]*"/g;

/**
 * Finds the classes that Tailwind has by default and our theme does not, such as p-4 or text-sm.
 * Without this they would do nothing on the page, and nobody would be told.
 */
export async function classChecker() {
  const load = (css: string) => loadDesignSystem(css, { base: dirname(STYLES_FILE) });
  const ours = await load(await readFile(STYLES_FILE, "utf8"));
  const byDefault = await load('@import "tailwindcss";');

  return (content: string) => {
    const lineOf = new Map<string, number>();
    for (const match of content.matchAll(STRINGS)) {
      for (const word of match[0].matchAll(/[^\s"'`=]+/g)) {
        const line = content.slice(0, match.index + word.index).split("\n").length;
        if (!lineOf.has(word[0])) lineOf.set(word[0], line);
      }
    }
    const words = [...lineOf.keys()];
    const known = ours.candidatesToCss(words);
    const usual = byDefault.candidatesToCss(words);
    return words
      .filter((_, index) => usual[index] && !known[index])
      .map((text) => ({ rule: "unknown-class", line: lineOf.get(text) ?? 1, text }));
  };
}
