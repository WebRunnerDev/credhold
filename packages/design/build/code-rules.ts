import type { Design } from "./design-file";

// What `zsd check-code` does not look at: motion, sizes other than spacing, effects, font weights
// and the names of colors. Like that tool, it finds literal values by their text and knows nothing
// of how a page looks.

export interface Finding {
  rule: string;
  line: number;
  text: string;
}

interface Permitted {
  sizes: Set<number>;
  /** Of borders and outlines. */
  lines: Set<number>;
  times: Set<number>;
  easings: Set<string>;
  weights: Set<string>;
}

const withoutSpaces = (text: string) => text.replaceAll(/\s/g, "").toLowerCase();
const milliseconds = (value: string, unit: string) => Number(value) * (unit === "s" ? 1000 : 1);

export function permittedValues(design: Design): Permitted {
  const zsd = design["x-zsd"];
  const { effects, ...motion } = zsd.motion;
  const effectText = JSON.stringify(effects);
  const sizeText = [
    ...[design.spacing, zsd.layout, zsd.border, zsd.accessibility].flatMap(Object.values),
    effectText,
  ].join(" ");
  const lineText = [...Object.values(zsd.border), zsd.accessibility["focus-width"]].join(" ");
  const pixels = (text: string) =>
    new Set([0, ...[...text.matchAll(/([\d.]+)px/g)].map(([, px]) => Number(px))]);
  const motionText = Object.values(motion).join(" ");
  return {
    sizes: pixels(sizeText),
    lines: pixels(lineText),
    times: new Set([
      0,
      ...[...`${motionText} ${effectText}`.matchAll(/([\d.]+)(ms|s)\b/g)].map(([, value, unit]) =>
        milliseconds(String(value), String(unit)),
      ),
    ]),
    easings: new Set((motionText.match(/cubic-bezier\([^)]*\)/g) ?? []).map(withoutSpaces)),
    weights: new Set(Object.values(design.typography).map(({ fontWeight }) => String(fontWeight))),
  };
}

const COLOR_NAMES =
  "aqua|beige|black|blue|brown|coral|crimson|cyan|fuchsia|gold|gray|green|grey|indigo|ivory|khaki|lavender|lime|magenta|maroon|navy|olive|orange|orchid|pink|plum|purple|red|salmon|silver|tan|teal|tomato|turquoise|violet|wheat|white|yellow|(?:dark|light|medium|deep|pale|hot)[a-z]+";

const SIZE_PROPERTIES =
  "(?:(?:min|max)-)?(?:width|height|inline-size|block-size)|inset(?:-[a-z-]+)?|top|right|bottom|left|flex-basis|outline-offset|translate|transform";

// Two ways to write a value: a declaration, also as a string in a style object, and a class.
const declaration = (properties: string) =>
  new RegExp(`(?<![\\w-])(?:${properties})["']?\\s*:\\s*([^;{}]+)`, "g");
const PREFIX = "(?<![\\w-])";

const SIZES = [
  declaration(SIZE_PROPERTIES),
  /(?<![\w-])-?(?:(?:min-|max-)?[wh]|size|basis|inset(?:-[xyse])?|top|right|bottom|left|start|end|outline-offset|translate-[xy])-\[([^\]\s]+)\]/g,
];
const LINES = [
  declaration("border(?:-(?:top|right|bottom|left|width))*|outline(?:-width)?"),
  /(?<![\w-])(?:border(?:-[trblxyse])?|outline)-\[([^\]\s]+)\]/g,
];
const LINE_CLASS = /(?<![\w-])(?:border(?:-[trblxyse])?|outline)-(\d+)(?![\w-])/g;
const TIMES = [
  declaration("(?:transition|animation)(?:-duration|-delay)?"),
  /(?<![\w-])(?:transition|duration|delay|animate)-\[([^\]\s]+)\]/g,
];
const TIME_CLASS = new RegExp(`${PREFIX}(?:duration|delay)-(\\d+)(?![\\w-])`, "g");
/** The options of the Web Animations API, in milliseconds. */
const TIME_OPTION = /(?<![\w-])(?:duration|delay|endDelay)\s*:\s*(\d+(?:\.\d+)?)\b(?!m?s)/g;
const EASINGS = [
  declaration("(?:transition|animation)(?:-timing-function)?|easing"),
  /(?<![\w-])(?:transition|ease|animate)-\[([^\]\s]+)\]/g,
];
const EASING =
  /cubic-bezier\([^)]*\)|steps\([^)]*\)|(?<![\w-])(?:ease(?:-in)?(?:-out)?|linear)(?![\w-])/g;
const EASING_CLASS = /(?<![\w-])ease-(?:linear|in|out|in-out)(?![\w-])/g;
const EFFECTS =
  /(?<![\w-])(?:text-shadow|(?:-webkit-)?filter|mix-blend-mode)\s*:\s*(?!none)[^;{}\n]+|(?<![\w-])(?:drop-shadow|text-shadow|inset-shadow|shadow|inset-ring|ring|blur|mix-blend)-(?:\[[^\]\s]+\]|\d+|[a-z]+)(?![\w-])|(?<![\w-])rounded(?:-[a-z]{1,2})?-full(?![\w-])|(?<=animation[^;{}]*)\binfinite\b/g;
const WEIGHTS = [declaration("font-weight|fontWeight"), /(?<![\w-])font-\[([^\]\s]+)\]/g];
const NAMED_COLORS = new RegExp(
  `(?<![\\w-])(?:color|background(?:-color|Color)?|(?:border|outline)(?:-[a-z]+)*|(?:border|outline)Color|fill|stroke|caret-color|accent-color)["']?\\s*:[^;{}\\n]*?(?<![\\w-])(${COLOR_NAMES})(?![\\w-])|(?<![\\w-])(?:bg|text|border|outline|fill|stroke|caret|accent|decoration)-\\[(${COLOR_NAMES})\\]`,
  "g",
);
const EXCEPTION = /design-check-ignore(-next-line)?\s+([a-z-]+)\s*:\s*\S/;

/** The values in the text that DESIGN.md does not have. */
export function checkText(content: string, permitted: Permitted): Finding[] {
  const lines = content.split("\n");
  const ignored = new Set(
    lines.flatMap((line, index) => {
      const [, nextLine, rule] = line.match(EXCEPTION) ?? [];
      return rule ? [`${rule}:${index + (nextLine ? 2 : 1)}`] : [];
    }),
  );
  const findings: Finding[] = [];
  const add = (rule: string, index: number, text: string) => {
    const line = content.slice(0, index).split("\n").length;
    if (!ignored.has(`${rule}:${line}`)) findings.push({ rule, line, text: text.trim() });
  };
  /** Looks at every part of the values that the patterns catch. */
  const inValues = (
    patterns: RegExp[],
    part: RegExp,
    isPermitted: (match: RegExpMatchArray) => boolean,
    rule: string,
  ) => {
    for (const match of patterns.flatMap((pattern) => [...content.matchAll(pattern)])) {
      const value = match[1] ?? "";
      const start = match.index + match[0].lastIndexOf(value);
      for (const found of value.matchAll(part)) {
        if (!isPermitted(found)) add(rule, start + found.index, found[0]);
      }
    }
  };
  /** Looks at classes and options whose value is a bare number. */
  const bareNumbers = (pattern: RegExp, numbers: Set<number>, rule: string) => {
    for (const match of content.matchAll(pattern)) {
      if (!numbers.has(Number(match[1]))) add(rule, match.index, match[0]);
    }
  };

  const { sizes, lines: lineWidths, times, easings, weights } = permitted;
  const length = /(\d*\.?\d+)(px|rem)\b/g;
  const isIn =
    (values: Set<number>) =>
    ([, value, unit]: RegExpMatchArray) =>
      values.has(Number(value) * (unit === "rem" ? 16 : 1));
  inValues(SIZES, length, isIn(sizes), "size-value");
  inValues(LINES, length, isIn(lineWidths), "size-value");
  bareNumbers(LINE_CLASS, lineWidths, "size-value");
  inValues(
    TIMES,
    /(\d*\.?\d+)(ms|s)\b/g,
    ([, value, unit]) => times.has(milliseconds(String(value), String(unit))),
    "motion-time",
  );
  bareNumbers(TIME_CLASS, times, "motion-time");
  bareNumbers(TIME_OPTION, times, "motion-time");
  inValues(EASINGS, EASING, ([text]) => easings.has(withoutSpaces(text)), "motion-easing");
  for (const match of content.matchAll(EASING_CLASS)) add("motion-easing", match.index, match[0]);
  inValues(
    WEIGHTS,
    /\b(?:\d{3}|bold|bolder|lighter)\b/g,
    ([text]) => weights.has(text),
    "font-weight",
  );
  for (const match of content.matchAll(EFFECTS)) add("effect", match.index, match[0]);
  for (const match of content.matchAll(NAMED_COLORS)) {
    add("color-name", match.index + match[0].search(/\S/), String(match[1] ?? match[2]));
  }
  return findings;
}
