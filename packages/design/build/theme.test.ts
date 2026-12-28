import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { DESIGN_FILE, THEME_FILE } from "./paths";
import { buildTheme } from "./theme";

const design = await readFile(DESIGN_FILE, "utf8");
const theme = await buildTheme(design);

const blockOf = (head: string) => theme.split(`${head} {`)[1]?.split("}")[0];

describe("the theme", () => {
  it("is the one in the repository", async () => {
    expect(await readFile(THEME_FILE, "utf8")).toBe(theme);
  });

  it("follows DESIGN.md", async () => {
    const changed = await buildTheme(design.replaceAll("#F4F5EF", "#F4F5EE"));
    expect(changed).toBe(theme.replaceAll("#F4F5EF", "#F4F5EE"));
    expect(changed).not.toBe(theme);
  });

  it("has the colors of both modes", () => {
    expect(blockOf(":root")).toContain("--zsd-colors-surface: #0D0E0C;");
    expect(blockOf(':root[data-mode="light"]')).toContain("--zsd-colors-surface: #F4F5EF;");
    expect(blockOf(":root:not([data-mode])")).toContain("--zsd-colors-surface: #F4F5EF;");
  });

  it("gives the variables of shadcn/ui the tokens of the map", () => {
    expect(blockOf(":root")).toContain("--popover: var(--zsd-colors-surface-raised);");
    expect(blockOf("@theme inline")).toContain("--color-popover: var(--popover);");
  });

  it("has the durations and curves of the motion", () => {
    expect(blockOf(":root")).toContain("--zsd-x-zsd-motion-duration-slow: 280ms;");
    expect(blockOf("@theme inline")).toContain("--transition-duration-zsd-slow: var(");
    expect(blockOf("@theme inline")).toContain("--ease-zsd-plate: var(");
  });

  it("gives breakpoints as values, since a media query cannot read a variable", () => {
    expect(blockOf("@theme inline")).toContain("--breakpoint-zsd-md: 768px;");
  });
});
