import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Design, readDesign, withDesign } from "./design-file";
import { ZSD } from "./paths";

const run = promisify(execFile);

const TIME = /^\d+(?:\.\d+)?m?s$/;

/** The names of the motion values that a class can use, by the namespace of the Tailwind theme. */
function motionTheme(motion: Design["x-zsd"]["motion"]) {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(motion)) {
    const token = `var(--zsd-x-zsd-motion-${name})`;
    if (name.startsWith("easing-")) lines.push(`--ease-zsd-${name.slice(7)}: ${token};`);
    else if (typeof value === "string" && TIME.test(value)) {
      const short = name.replace(/^duration-/, "");
      lines.push(`--transition-duration-zsd-${short}: ${token};`);
      lines.push(`--transition-delay-zsd-${short}: ${token};`);
    }
  }
  return lines;
}

/**
 * The export of the plugin's tool refuses a file whose motion or background is described with lists
 * and objects. They are rules for people, not values, so it gets a copy without them.
 */
function withoutRules(content: string, design: Design): string {
  const motion = Object.fromEntries(
    Object.entries(design["x-zsd"].motion).filter(
      ([name]) => name === "stagger" || name.startsWith("duration-") || name.startsWith("easing-"),
    ),
  ) as Design["x-zsd"]["motion"];
  const { "background-field": _, ...rest } = design["x-zsd"];
  return withDesign(content, { ...design, "x-zsd": { ...rest, motion } });
}

const linesOf = (css: string, block: string) => {
  const [, body] = css.match(new RegExp(`${block} \\{\\n([\\s\\S]*?)\\n\\}`)) ?? [];
  if (!body) throw new Error(`The export has no ${block} block`);
  return body.split("\n").map((line) => line.trim());
};

const block = (head: string, lines: string[], indent = "") =>
  [`${indent}${head} {`, ...lines.map((line) => `${indent}  ${line}`), `${indent}}`].join("\n");

/** The Tailwind theme and the shadcn/ui variables for the content of a DESIGN.md. */
export async function buildTheme(content: string): Promise<string> {
  const design = readDesign(content);
  const { breakpoints, implementation, motion } = design["x-zsd"];

  const folder = await mkdtemp(join(tmpdir(), "credhold-theme-"));
  let dark: string;
  let light: string;
  try {
    const source = join(folder, "DESIGN.md");
    await writeFile(source, withoutRules(content, design));
    const exportMode = async (mode: string) => {
      const out = join(folder, `${mode}.css`);
      await run("node", [
        ZSD,
        "export",
        source,
        "--format",
        "tailwind",
        "--mode",
        mode,
        "--out",
        out,
      ]);
      return readFile(out, "utf8");
    };
    dark = await exportMode("default");
    light = await exportMode("light");
  } finally {
    await rm(folder, { recursive: true });
  }

  const darkValues = linesOf(dark, ":root");
  const inDark = new Set(darkValues);
  const lightValues = [
    "color-scheme: light;",
    ...linesOf(light, ":root").filter((line) => !inDark.has(line)),
  ];
  const shadcn = Object.entries(implementation["shadcn-map"]);
  const theme = [
    ...linesOf(dark, "@theme inline").map((line) =>
      // A media query cannot read a variable, so the breakpoints need the values themselves.
      line.replace(/^(--breakpoint-zsd-([a-z0-9-]+)): .*/, (_, name, key) => {
        return `${name}: ${breakpoints[key]};`;
      }),
    ),
    ...motionTheme(motion),
    ...shadcn.map(([name]) => `--color-${name}: var(--${name});`),
    "--spacing-0: 0px;",
    "--default-font-family: var(--zsd-typography-body-md-font-family);",
    "--default-mono-font-family: var(--zsd-typography-data-md-font-family);",
    "--default-transition-duration: var(--zsd-x-zsd-motion-duration-fast);",
    "--default-transition-timing-function: var(--zsd-x-zsd-motion-easing-standard);",
  ];

  return `${[
    "/* Generated from DESIGN.md by `bun run design:theme`. Do not edit. */",
    block(":root", [
      "color-scheme: dark;",
      ...darkValues,
      ...shadcn.map(([name, token]) => `--${name}: var(--zsd-colors-${token});`),
    ]),
    "/* The light mode, by the system until the user selects a mode. */",
    `@media (prefers-color-scheme: light) {\n${block(":root:not([data-mode])", lightValues, "  ")}\n}`,
    block(':root[data-mode="light"]', lightValues),
    block("@theme inline", theme),
  ].join("\n\n")}\n`;
}
