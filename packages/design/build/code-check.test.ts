import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { checkFiles, codeChecker } from "./check-files";
import { CONFIG_FILE, DESIGN_FILE, ZSD } from "./paths";

const check = await codeChecker();
const rulesIn = (file: string, code: string) => [
  ...new Set(check(file, code).map(({ rule }) => rule)),
];

async function temporaryFolder() {
  const folder = await mkdtemp(join(tmpdir(), "credhold-design-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  return folder;
}

describe("a value that DESIGN.md does not have is refused", () => {
  it.each([
    ["color-value", "bg-[#123456]"],
    ["color-value", "hover:bg-primary/90"],
    ["color-value", "text-foreground/60"],
    ["color-name", "bg-[tomato]"],
    ["color-name", "border-t-[red]"],
    ["unknown-class", "bg-blue-500"],
    ["size-value", "p-[13px]"],
    ["size-value", "-mt-[13px]"],
    ["size-value", "w-[333px]"],
    ["size-value", "zsd-md:w-[20.8rem]"],
    ["size-value", "max-w-[65ch]"],
    ["size-value", "grid-cols-[333px_1fr]"],
    ["size-value", "translate-x-[13px]"],
    ["size-value", "border-4"],
    ["size-value", "border-r-4"],
    ["size-value", "rounded-[9px]"],
    ["size-value", "text-[13px]"],
    ["size-value", "leading-[17px]"],
    ["effect", "rounded-full"],
    ["effect", "rounded-[50%]"],
    ["font-family", "font-[Inter]"],
    ["font-weight", "font-[700]"],
    ["effect", "ring"],
    ["effect", "ring-2"],
    ["effect", "shadow-[0_0_8px_var(--primary)]"],
    ["effect", "blur-[2px]"],
    ["effect", "backdrop-blur-[2px]"],
    ["effect", "animate-[x_180ms_infinite]"],
    ["effect", "bg-linear-to-r"],
    ["motion-time", "duration-150"],
    ["motion-easing", "ease-linear"],
    ["breakpoint", "min-[700px]:flex"],
    ["unknown-class", "p-4"],
    ["unknown-class", "hover:text-sm"],
    ["unknown-class", "shadow-md"],
    ["unknown-class", "md:p-zsd-lg"],
    ["unknown-class", "p-zsd-xxl"],
    ["unknown-class", "bg-zsd-nope"],
  ])("%s in a class: %s", (rule, name) => {
    expect(rulesIn("bad.tsx", `<p className="flex ${name}" />`)).toContain(rule);
  });

  it.each([
    ["color-value", "color: #123456"],
    ["color-value", "background: rgb(1 2 3)"],
    ["color-name", "border: 1px solid red"],
    ["color-name", "color: RebeccaPurple"],
    ["font-family", "font-family: Inter, sans-serif"],
    ["font-family", "font: 500 14px Inter"],
    ["font-weight", "font: 700 14px IBM Plex Sans"],
    ["font-weight", "font-weight: bold"],
    ["size-value", "font-size: 1.3em"],
    ["size-value", "line-height: 3"],
    ["size-value", "min-height: 37px"],
    ["size-value", "flex: 0 0 333px"],
    ["size-value", "border-inline-end: 4px solid var(--input)"],
    ["effect", "border-radius: 50%"],
    ["effect", "box-shadow: 0 0 8px var(--primary)"],
    ["effect", "text-shadow: 0 0 8px var(--primary)"],
    ["effect", "background: linear-gradient(var(--primary), var(--input))"],
    ["effect", "animation: open 180ms infinite"],
    ["motion-time", "transition: opacity 0.4s, transform 0.35s"],
    ["motion-easing", "animation: open 180ms ease-in"],
    ["motion-easing", "transition-timing-function: cubic-bezier(0.1, 0.8, 0.2, 1)"],
    ["unknown-class", "@apply p-4"],
  ])("%s in CSS: %s", (rule, css) => {
    expect(rulesIn("bad.css", `.bad {\n  ${css};\n}\n`)).toContain(rule);
  });

  it("in a media query of CSS", () => {
    expect(rulesIn("bad.css", "@media (min-width: 700px) { p { margin: 0 } }")).toEqual([
      "breakpoint",
    ]);
  });

  it.each([
    ["size-value", 'fontSize: "13px"'],
    ["size-value", "fontSize: 13"],
    ["size-value", "padding: -13"],
    ["size-value", "width: isOpen ? 333 : 0"],
    ["size-value", 'maxWidth: "333px"'],
    ["size-value", `width: \`calc(100% - 13px - \${gap})\``],
    ["size-value", 'borderRight: "4px solid"'],
    ["font-family", 'fontFamily: "Inter"'],
    ["font-weight", "fontWeight: 700"],
    ["color-name", 'borderBottomColor: "red"'],
    ["effect", 'boxShadow: "0 0 8px var(--primary)"'],
    ["effect", 'WebkitBackdropFilter: "blur(4px)"'],
    ["effect", 'mixBlendMode: "screen"'],
    ["motion-time", 'transitionDuration: "350ms"'],
  ])("%s in a style: %s", (rule, style) => {
    expect(rulesIn("bad.tsx", `<p style={{ ${style} }} />`)).toEqual([rule]);
    expect(rulesIn("bad.ts", `export const a: CSSProperties = { ${style} };`)).toEqual([rule]);
  });

  it.each([
    ["size-value", "row.style.width = '333px';"],
    ["size-value", "row.style.setProperty('width', '333px');"],
    ["motion-time", "row.animate(frames, 350);"],
    ["motion-time", "row.animate(frames, { duration: 350 });"],
    ["motion-time", "row.animate(frames, { duration: 180, delay: 35 });"],
    ["motion-easing", 'row.animate(frames, { duration: 180, easing: "ease-out" });'],
    ["effect", "row.animate(frames, { duration: 180, iterations: Infinity });"],
    ["size-value", 'row.animate([{ transform: "translateX(13px)" }, {}], 180);'],
    ["breakpoint", 'matchMedia("(min-width: 700px)");'],
    ["color-name", '<path fill="black" />;'],
    ["color-value", '<Icon color="#123456" />;'],
  ])("%s in code: %s", (rule, code) => {
    expect(rulesIn("bad.tsx", code)).toEqual([rule]);
  });

  it.each([
    ["a call", 'cn("flex", isOpen && "p-4")'],
    ["the names of an object", 'cn({ "p-4": isOpen })'],
    ["a condition", 'isOpen ? "p-4" : "flex"'],
    ["a template", `\`flex p-4 \${more}\``],
    ["what a template puts in", `\`flex \${isOpen ? "p-4" : ""}\``],
  ])("when the class is in %s", (_, value) => {
    expect(rulesIn("bad.tsx", `<p className={${value}} />`)).toEqual(["unknown-class"]);
  });

  it.each([
    ["a constant", 'const box = "p-4"; <p className={box} />;'],
    ["an object of variants", 'const b = { big: "p-4" }; <p className={b[size]} />;'],
    ["the variants of a control", 'cva("flex", { variants: { size: { big: "p-4" } } });'],
    ["a joined variant", 'cva("", { compoundVariants: [{ size: "big", className: "p-4" }] });'],
    ["a constant for another file", 'export const box = "flex p-4";'],
  ])("when the class is in %s of the file", (_, code) => {
    expect(rulesIn("bad.tsx", code)).toEqual(["unknown-class"]);
  });
});

describe("a value of DESIGN.md is let through", () => {
  it.each([
    "flex bg-primary p-zsd-md text-zsd-label-md rounded-zsd-sm zsd-md:p-zsd-lg max-zsd-md:hidden",
    "border outline-2 w-[240px] w-1/2 h-full min-h-dvh inset-0 z-50 -translate-x-1/2 sr-only",
    "border-l-4 border-zsd-focus group peer/name group-hover:flex data-[state=open]:flex",
    "duration-zsd-base ease-zsd-plate duration-280 ease-[cubic-bezier(.6,0,.3,1)]",
    "shadow-none ring-0 hover:shadow-none animate-none bg-transparent text-current",
    "dark:bg-muted",
  ])("in classes: %s", (names) => {
    expect(check("good.tsx", `<p className="${names}" />`)).toEqual([]);
  });

  it.each([
    "transition: transform 120ms cubic-bezier(.2, .8, .2, 1), opacity 180ms",
    "animation: plate 400ms cubic-bezier(0.6, 0, 0.3, 1) 160ms both",
    "animation: rows 300ms 60ms",
    "transform: translateX(12px)",
    "filter: none; text-shadow: none; box-shadow: none",
    "font: 500 14px/1.4 'IBM Plex Sans', system-ui, sans-serif",
    "color: #C6F432; background: transparent",
    "border-inline-start: 4px solid var(--zsd-colors-focus)",
    "letter-spacing: -0.3px; line-height: 1.5; margin: 0 auto",
    "width: calc(100% - 16px); height: 100dvh",
  ])("in CSS: %s", (css) => {
    expect(check("good.css", `.good {\n  ${css};\n}\n`)).toEqual([]);
  });

  it.each([
    '<p style={{ filter: "none", opacity: 0.5, zIndex: 13, flexGrow: 3, width: 240 }} />;',
    `<p style={{ width: \`\${percent}%\`, "--row": 13 }} />;`,
    'row.animate(frames, { duration: 520, delay: 160, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });',
    'matchMedia("(min-width: 768px)");',
  ])("in code: %s", (code) => {
    expect(check("good.tsx", code)).toEqual([]);
  });

  it("in the breakpoints of CSS", () => {
    expect(check("good.css", "@media (min-width: 768px) { p { margin: 0 } }")).toEqual([]);
  });
});

it.each([
  "type Query = { filter: string; color: string };",
  "const { filter: query } = search; useList({ filter: query });",
  "const retry = { delay: 5000, duration: 3600 }; toast({ duration: 4000 });",
  'el.addEventListener("blur", save); const kind = "shadow"; const word = "rounded";',
  "const theme = { color: palette.primary, border: 'red', width: 333 };",
  'const text = "The table is hidden"; const list = ["red", "p-4"];',
  '<p className={mode === "dark" ? "flex" : undefined} title="p-4" />;',
])("code that is not about the look is left alone: %s", (code) => {
  expect(check("other.tsx", code)).toEqual([]);
});

describe("an exception", () => {
  it.each([
    ["size-value", '<p className="w-[333px]" />'],
    ["unknown-class", '<p className="p-4" />'],
    ["effect", "<p style={{ filter: 'blur(2px)' }} />"],
  ])("lets %s through on the next line, with a reason", (rule, line) => {
    const comment = `// design-check-ignore-next-line ${rule}`;
    expect(rulesIn("bad.tsx", `${comment}: the size of the picture\n${line}`)).toEqual([]);
    expect(rulesIn("bad.tsx", `${comment}\n${line}`)).toEqual([rule]);
  });
});

describe("the check of the repository", () => {
  it("finds the code of apps and packages, without tests and generated files", async () => {
    const root = await temporaryFolder();
    const bad = '<p className="flex p-4" />;\n';
    const files = ["apps/web/src/a/bad.tsx", "packages/ui/src/bad.ts", "packages/ui/src/bad.css"];
    const skipped = [
      "apps/web/src/a.test.ts",
      "apps/web/test/a.ts",
      "packages/design/src/theme.css",
    ];
    for (const file of [...files, ...skipped]) {
      await mkdir(join(root, file, ".."), { recursive: true });
      const isTsx = file.endsWith("x");
      const isCss = file.endsWith(".css");
      const code = isCss ? "p { margin: 13px }" : isTsx ? bad : 'export const a = "flex p-4";';
      await writeFile(join(root, file), code);
    }
    const { findings } = await checkFiles(root);
    expect(findings.map(({ file }) => file).sort()).toEqual(files.sort());
  });

  it("finds nothing in our own code", async () => {
    const { files, findings } = await checkFiles();
    expect(files).toContain("apps/web/src/components/ui/button.tsx");
    expect(files).toContain("packages/design/src/base.css");
    expect(findings).toEqual([]);
  });

  it("has the tool of the plugin refuse the effects and fonts of a bad page", async () => {
    const folder = await temporaryFolder();
    const { rules } = JSON.parse(await readFile(CONFIG_FILE, "utf8"));
    const code = '<p className="shadow-md bg-linear-to-r bg-[#123456] font-[Inter]">🔒</p>;\n';
    await writeFile(join(folder, "bad.tsx"), code);
    const config = join(folder, "config.json");
    await writeFile(config, JSON.stringify({ rules, extensions: [".tsx"] }));
    const args = [ZSD, "check-code", DESIGN_FILE, "--config", config, "--strict"];
    const { status, stdout } = spawnSync("node", args, { encoding: "utf8" });
    expect(status).toBe(1);
    for (const rule of ["avoid-shadow", "avoid-gradient", "avoid-emoji", "color-value"]) {
      expect(stdout).toContain(rule);
    }
  });
});
