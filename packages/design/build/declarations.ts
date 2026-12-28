import parseValue, { type Node } from "postcss-value-parser";
import { COLOR_NAMES } from "./color-names";
import { curve, familiesOf, type Permitted } from "./permitted";

export interface Problem {
  rule: string;
  text: string;
}

const COLORED = /color$|^(?:background|border|outline|fill|stroke|column-rule|text-decoration)|^--/;
const LINES =
  /^(?:border(?:-(?:top|right|bottom|left|inline|block))?(?:-(?:start|end))?|outline|column-rule|stroke)(?:-width)?$/;
const LEADING_EDGE = /^border-(?:left|inline-start)(?:-width)?$/;
const SPACES = /^(?:margin|padding|(?:row-|column-)?gap|scroll-(?:margin|padding))/;
const TIMED = /^(?:transition|animation)(?:-duration|-delay|-timing-function)?$|^--animate-/;
const EFFECTS = /^(?:box-shadow|text-shadow|(?:-webkit-)?(?:backdrop-)?filter|mix-blend-mode)$/;

const KEYWORDS = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "normal",
  "none",
]);
const COLOR_FUNCTIONS = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)$/i;
const EASING_NAMES = /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/;
const LENGTH = /^[-+]?(\d*\.?\d+)(px|rem|em|ex|ch|pt|pc|cm|mm|in|lh|rlh)$/i;
const TIME = /^[-+]?(\d*\.?\d+)(ms|s)$/i;

/** In pixels, or NaN for a unit that depends on the font or on paper. */
function toPixels(text: string) {
  const [, value, unit] = text.match(LENGTH) ?? [];
  if (!unit) return undefined;
  if (Number(value) === 0) return 0;
  const size = { px: 1, rem: 16 }[unit.toLowerCase()];
  return size ? Number(value) * size : Number.NaN;
}

function wordsOf(value: string) {
  const words: string[] = [];
  parseValue(value).walk((node) => {
    if (node.type === "function" && node.value.toLowerCase() === "url") return false;
    if (node.type === "word") words.push(node.value);
  });
  return words;
}

function functionsOf(value: string) {
  const functions: { name: string; text: string }[] = [];
  parseValue(value).walk((node) => {
    if (node.type === "function") {
      functions.push({ name: node.value.toLowerCase(), text: parseValue.stringify(node) });
    }
  });
  return functions;
}

function checkColors(value: string, { colors }: Permitted): Problem[] {
  return [
    ...functionsOf(value)
      .filter(({ name }) => COLOR_FUNCTIONS.test(name))
      .map(({ text }) => ({ rule: "color-value", text })),
    ...wordsOf(value).flatMap((text) => {
      const word = text.toLowerCase();
      if (COLOR_NAMES.has(word)) return [{ rule: "color-name", text }];
      const isColor = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(word);
      return isColor && !colors.has(word) ? [{ rule: "color-value", text }] : [];
    }),
  ];
}

function checkMotion(property: string, value: string, permitted: Permitted): Problem[] {
  const problems: Problem[] = [];
  const parts: Node[][] = [[]];
  for (const node of parseValue(value).nodes) {
    if (node.type === "div" && node.value === ",") parts.push([]);
    else parts.at(-1)?.push(node);
  }
  for (const part of parts) {
    // In the short form the first time is the duration and the second the delay.
    let isDelay = property.endsWith("-delay");
    for (const node of part) {
      const text = parseValue.stringify(node);
      const [, time, unit] = text.match(TIME) ?? [];
      if (time) {
        const milliseconds = Number(time) * (unit?.toLowerCase() === "s" ? 1000 : 1);
        if (!isPermittedTime(milliseconds, isDelay, permitted)) {
          problems.push({ rule: "motion-time", text });
        }
        isDelay = true;
      } else if (text.startsWith("var(")) {
        if (/duration/.test(text)) isDelay = true;
      } else if (text === "infinite") {
        problems.push({ rule: "effect", text });
      } else if (!isPermittedEasing(text, permitted)) {
        problems.push({ rule: "motion-easing", text });
      }
    }
  }
  return problems;
}

export const isPermittedTime = (
  milliseconds: number,
  isDelay: boolean,
  { durations, stagger }: Permitted,
) => durations.has(milliseconds) || (isDelay && milliseconds % stagger === 0);

export const isPermittedEasing = (text: string, { easings }: Permitted) =>
  text.startsWith("cubic-bezier(")
    ? easings.has(curve(text))
    : !EASING_NAMES.test(text) && !/^(?:steps|linear)\(/.test(text);

function checkFont(property: string, value: string, permitted: Permitted): Problem[] {
  const problems: Problem[] = [];
  const isShort = property === "font";
  const words = wordsOf(value);
  if (isShort || property === "font-weight") {
    for (const text of words) {
      const isWeight = /^(?:\d{1,4}|bold|bolder|lighter)$/.test(text);
      if (isWeight && !permitted.weights.has(text)) problems.push({ rule: "font-weight", text });
    }
  }
  if (isShort || property === "font-family") {
    const names = isShort ? value.replace(/^.*?\d(?:px|rem|em|%)(?:\s*\/\s*\S+)?\s+/, "") : value;
    for (const name of familiesOf(names)) {
      if (!name.startsWith("var(") && !KEYWORDS.has(name) && !permitted.families.has(name)) {
        problems.push({ rule: "font-family", text: name });
      }
    }
  }
  if (isShort || property === "font-size") {
    for (const text of words) {
      const size = toPixels(text);
      if (
        size !== undefined ? !permitted.fontSizes.has(size) : /^[\d.]+(?:%|[a-z]+)$/i.test(text)
      ) {
        problems.push({ rule: "size-value", text });
      }
    }
  }
  return problems;
}

function sizesFor(property: string, permitted: Permitted) {
  if (LEADING_EDGE.test(property)) return new Set([...permitted.lines, permitted.marker]);
  if (LINES.test(property)) return permitted.lines;
  if (property.endsWith("radius")) return permitted.radii;
  if (SPACES.test(property)) return permitted.spaces;
  if (property === "letter-spacing") return permitted.letterSpacings;
  return permitted.sizes;
}

function checkSizes(property: string, value: string, permitted: Permitted): Problem[] {
  const sizes = sizesFor(property, permitted);
  const words = wordsOf(value);
  const problems = words
    .filter((text) => {
      const size = toPixels(text);
      return size !== undefined && !sizes.has(size);
    })
    .map((text) => ({ rule: "size-value", text }));
  if (property.endsWith("radius") && words.some((text) => /%$|^infinity$/i.test(text))) {
    problems.push({ rule: "effect", text: value });
  }
  if (property === "line-height") {
    const isBad = (text: string) =>
      /^[\d.]+%?$/.test(text) && !permitted.lineHeights.has(Number(text));
    problems.push(...words.filter(isBad).map((text) => ({ rule: "size-value", text })));
  }
  return problems;
}

/** The values of one declaration that DESIGN.md does not have. */
export function checkDeclaration(property: string, value: string, permitted: Permitted): Problem[] {
  if (EFFECTS.test(property)) {
    return KEYWORDS.has(value.trim()) ? [] : [{ rule: "effect", text: `${property}: ${value}` }];
  }
  if (TIMED.test(property)) return checkMotion(property, value, permitted);
  if (/^font(?:-weight|-family|-size)?$/.test(property))
    return checkFont(property, value, permitted);
  const problems = checkSizes(property, value, permitted);
  if (COLORED.test(property)) problems.push(...checkColors(value, permitted));
  for (const { name, text } of functionsOf(value)) {
    if (name.endsWith("-gradient")) problems.push({ rule: "effect", text });
  }
  return problems;
}

/** The widths in a media query that are not breakpoints. */
export const checkMedia = (query: string, { breakpoints }: Permitted): Problem[] =>
  [...query.matchAll(/\d*\.?\d+(?:px|r?em)\b/g)]
    .map(([text]) => text)
    .filter((text) => !breakpoints.has(toPixels(text) ?? 0))
    .map((text) => ({ rule: "breakpoint", text }));
