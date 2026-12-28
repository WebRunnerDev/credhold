import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { __unstable__loadDesignSystem as loadDesignSystem } from "@tailwindcss/node";
import { parse } from "postcss";
import { checkDeclaration, checkMedia, type Problem } from "./declarations";
import { STYLES_FILE } from "./paths";
import type { Permitted } from "./permitted";

/** They turn an effect off, though Tailwind writes that as an effect of size zero. */
const NO_EFFECT = /(?:^|:)(?:[a-z]+-)*(?:shadow|ring|blur)-(?:none|0)$/;
/** They only mark an element for the classes of others, or hide it by a well-known recipe. */
const WITHOUT_VALUES = /^(?:group|peer)(?:\/|$)|(?:^|:)(?:not-)?sr-only$/;

export type ClassChecker = Awaited<ReturnType<typeof classChecker>>;

/** Compiles classes with our Tailwind theme and checks the CSS that comes out. */
export async function classChecker(permitted: Permitted) {
  const load = (css: string) => loadDesignSystem(css, { base: dirname(STYLES_FILE) });
  const ours = await load(await readFile(STYLES_FILE, "utf8"));
  const byDefault = await load('@import "tailwindcss";');
  const isKnown = (name: string) =>
    WITHOUT_VALUES.test(name) || Boolean(ours.candidatesToCss([name])[0]);

  return {
    /** Whether a text that may be anything is a list of classes. */
    isClassList(text: string) {
      const names = text.split(/\s+/).filter(Boolean);
      const isClass = (name: string) =>
        isKnown(name) || Boolean(byDefault.candidatesToCss([name])[0]);
      return names.length > 1 && names.every(isClass);
    },

    check(name: string): Problem[] {
      if (WITHOUT_VALUES.test(name)) return [];
      const [css] = ours.candidatesToCss([name]);
      // Nothing would come of it on the page, and nobody would be told.
      if (!css) return [{ rule: "unknown-class", text: name }];
      const rules = new Set<string>();
      const root = parse(css);
      root.walkAtRules("property", (rule) => void rule.remove());
      root.walkAtRules("media", ({ params }) => {
        for (const { rule } of checkMedia(params, permitted)) rules.add(rule);
      });
      root.walkDecls(({ prop, value }) => {
        if (prop.startsWith("--tw-") && !prop.startsWith("--tw-translate")) return;
        for (const { rule } of checkDeclaration(prop, value, permitted)) {
          if (rule !== "effect" || !NO_EFFECT.test(name)) rules.add(rule);
        }
      });
      return [...rules].map((rule) => ({ rule, text: name }));
    },
  };
}
