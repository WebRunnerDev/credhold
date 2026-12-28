import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classChecker } from "./classes";
import { checkText, permittedValues } from "./code-rules";
import { readDesign } from "./design-file";
import { CONFIG_FILE, DESIGN_FILE, ZSD } from "./paths";

const permitted = permittedValues(readDesign(await readFile(DESIGN_FILE, "utf8")));
const unknownClasses = await classChecker();

/** The rules that the check in CI breaks on for this code: those of the tool and our own. */
async function brokenRules(file: string, code: string) {
  const folder = await mkdtemp(join(tmpdir(), "credhold-design-"));
  try {
    const { rules } = JSON.parse(await readFile(CONFIG_FILE, "utf8"));
    await writeFile(join(folder, file), code);
    await writeFile(
      join(folder, "config.json"),
      JSON.stringify({ rules, extensions: [".tsx", ".css"] }),
    );
    const args = [
      ZSD,
      "check-code",
      DESIGN_FILE,
      "--config",
      join(folder, "config.json"),
      "--json",
    ];
    const { stdout } = spawnSync("node", args, { encoding: "utf8" });
    const { findings } = JSON.parse(stdout) as { findings: { rule: string; severity: string }[] };
    return new Set([
      ...findings.filter(({ severity }) => severity === "error").map(({ rule }) => rule),
      ...checkText(code, permitted).map(({ rule }) => rule),
      ...(file.endsWith(".css") ? [] : unknownClasses(code).map(({ rule }) => rule)),
    ]);
  } finally {
    await rm(folder, { recursive: true });
  }
}

describe("a value that DESIGN.md does not have", () => {
  it.each([
    ["a color", "color-value", "bg-[#123456]"],
    ["a color by name", "color-name", "bg-[tomato]"],
    ["a color of the default palette", "palette-class", "bg-blue-500"],
    ["a space", "dimension-value", "p-[13px]"],
    ["a width", "size-value", "w-[333px]"],
    ["a thick border", "size-value", "border-4"],
    ["a radius", "dimension-value", "rounded-[9px]"],
    ["a pill", "effect", "rounded-full"],
    ["a font size", "dimension-value", "text-[13px]"],
    ["a font weight", "font-weight", "font-[700]"],
    ["a default space", "unknown-class", "p-4"],
    ["a default font size", "unknown-class", "hover:text-sm"],
    ["a default shadow", "avoid-shadow", "shadow-md"],
    ["a shadow of its own", "effect", "shadow-[0_0_8px_var(--primary)]"],
    ["a blur", "effect", "blur-[2px]"],
    ["a gradient", "avoid-gradient", "bg-linear-to-r"],
    ["a duration", "motion-time", "duration-150"],
    ["a curve", "motion-easing", "ease-in-out"],
  ])("is refused in a class: %s", async (_, rule, name) => {
    expect(await brokenRules("bad.tsx", `<p className="flex ${name}" />`)).toContain(rule);
  });

  it.each([
    ["a color", "color-value", "color: #123456"],
    ["a color by name", "color-name", "border: 1px solid red"],
    ["a font", "font-family", "font-family: Inter, sans-serif"],
    ["a font weight", "font-weight", "font-weight: 700"],
    ["a font size", "dimension-value", "font-size: 13px"],
    ["a height", "size-value", "min-height: 37px"],
    ["a thick border", "size-value", "border-left: 4px solid var(--input)"],
    ["a shadow", "avoid-shadow", "box-shadow: 0 0 8px var(--primary)"],
    ["a text shadow", "effect", "text-shadow: 0 0 8px var(--primary)"],
    ["a duration", "motion-time", "transition: opacity 0.4s"],
    ["a curve", "motion-easing", "animation: open 180ms ease-in"],
    ["a loop", "effect", "animation: open 180ms infinite"],
  ])("is refused in CSS: %s", async (_, rule, css) => {
    expect(await brokenRules("bad.css", `.bad {\n  ${css};\n}\n`)).toContain(rule);
  });

  it("is refused in the options of an animation", async () => {
    const code = 'row.animate(frames, { duration: 400, easing: "ease-out" });';
    const rules = await brokenRules("bad.tsx", code);
    expect(rules).toContain("motion-time");
    expect(rules).toContain("motion-easing");
  });

  it("is let through with a reason", async () => {
    const line = '<p className="w-[333px]" />';
    const rule = "design-check-ignore-next-line size-value";
    expect(await brokenRules("bad.tsx", `// ${rule}: the size of the picture\n${line}`)).toEqual(
      new Set(),
    );
    expect(await brokenRules("bad.tsx", `// ${rule}\n${line}`)).toContain("size-value");
  });
});

describe("a value of DESIGN.md", () => {
  it.each([
    ["good.tsx", '<p className="flex bg-primary p-zsd-md text-zsd-label-md rounded-zsd-sm" />'],
    ["good.tsx", '<p className="border outline-2 w-[240px] duration-zsd-base ease-zsd-plate" />'],
    ["good.tsx", '<p className="duration-280 ease-[cubic-bezier(0.6,0,0.3,1)] zsd-md:flex" />'],
    [
      "good.tsx",
      'row.animate(frames, { duration: 520, delay: 80, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });',
    ],
    ["good.css", ".good {\n  transition: transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1);\n}\n"],
    [
      "good.css",
      ".good {\n  transform: translateX(12px);\n  font-weight: 600;\n  color: #C6F432;\n}\n",
    ],
  ])("is let through: %s %s", async (file, code) => {
    expect(await brokenRules(file, code)).toEqual(new Set());
  });
});
