import type { Design } from "./design-file";

/** The values that DESIGN.md has, by what they may be used for. Sizes are in pixels. */
export interface Permitted {
  colors: Set<string>;
  sizes: Set<number>;
  spaces: Set<number>;
  lines: Set<number>;
  /** The marker of the selected row, a line on the leading edge. */
  marker: number;
  radii: Set<number>;
  breakpoints: Set<number>;
  fontSizes: Set<number>;
  lineHeights: Set<number>;
  letterSpacings: Set<number>;
  weights: Set<string>;
  families: Set<string>;
  durations: Set<number>;
  /** Things that appear in sequence start any number of these apart. */
  stagger: number;
  easings: Set<string>;
}

const pixels = (values: string[]) =>
  new Set([
    0,
    ...values.flatMap((text) =>
      [...text.matchAll(/([\d.]+)px/g)].map(([, value]) => Number(value)),
    ),
  ]);

/** The same curve can be written with other spaces and zeros. */
export const curve = (text: string) => (text.match(/-?\d*\.?\d+/g) ?? []).map(Number).join(" ");

export const familiesOf = (text: string) =>
  text.split(",").map((name) => name.trim().replaceAll(/["']/g, "").toLowerCase());

export function permittedValues(design: Design): Permitted {
  const { layout, breakpoints, border, accessibility, elevation, modes, motion } = design["x-zsd"];
  const type = Object.values(design.typography);
  const effects = Object.values(motion.effects);
  const spaces = [...Object.values(design.spacing), ...Object.values(layout)];
  const lines = [...Object.values(border), String(accessibility["focus-width"])];
  const time = (name: string) => Number.parseInt(String(motion[name]), 10);
  const durations = Object.keys(motion).filter((name) => name.startsWith("duration-"));
  // "fast plus slow", "fast then base"
  const sums = effects.flatMap(({ duration = "" }) => {
    const [, first, second] = duration.match(/^(\w+) (?:plus|then) (\w+)$/) ?? [];
    return first && second ? [time(`duration-${first}`) + time(`duration-${second}`)] : [];
  });
  return {
    colors: new Set(
      [design.colors, elevation, ...Object.values(modes).map(({ colors }) => colors)]
        .flatMap(Object.values)
        .map((color: string) => color.toLowerCase()),
    ),
    sizes: pixels([
      ...spaces,
      ...lines,
      String(accessibility["focus-offset"]),
      ...effects.map(({ distance = "" }) => distance),
    ]),
    spaces: pixels(spaces),
    lines: pixels(lines),
    marker: Number.parseInt(String(design.spacing.xs), 10),
    radii: pixels(Object.values(design.rounded)),
    breakpoints: pixels(Object.values(breakpoints)),
    fontSizes: pixels(type.map(({ fontSize }) => fontSize)),
    lineHeights: new Set(type.map(({ lineHeight }) => lineHeight)),
    letterSpacings: pixels(type.map(({ letterSpacing }) => letterSpacing)),
    weights: new Set(type.map(({ fontWeight }) => String(fontWeight))),
    families: new Set(type.flatMap(({ fontFamily }) => familiesOf(fontFamily))),
    durations: new Set([0, ...durations.map(time), ...sums]),
    stagger: time("stagger"),
    easings: new Set(
      Object.entries(motion)
        .filter(([name]) => name.startsWith("easing-"))
        .map(([, value]) => curve(String(value))),
    ),
  };
}
