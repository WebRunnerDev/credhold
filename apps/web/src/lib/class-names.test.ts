import { describe, expect, it } from "vitest";
import { cn } from "./class-names";

describe("cn", () => {
  it.each([
    ["p-zsd-xl", "p-zsd-md"],
    ["px-zsd-md", "px-0"],
    ["gap-zsd-lg", "gap-zsd-sm"],
    ["w-full", "w-zsd-icon"],
    ["rounded-zsd-sm", "rounded-zsd-none"],
    ["zsd-md:p-zsd-xl", "zsd-md:p-zsd-md"],
    ["text-zsd-body-md", "text-zsd-data-lg"],
    ["bg-primary", "bg-zsd-surface-raised"],
    ["duration-zsd-fast", "duration-zsd-base"],
    ["ease-zsd-standard", "ease-zsd-plate"],
    ["animate-open-layer", "animate-none"],
  ])("replaces %s with the later %s", (first, second) => {
    expect(cn(first, second)).toBe(second);
  });

  it("keeps a font size beside a color and a font", () => {
    const classes = "font-zsd-label-md text-zsd-label-md text-primary-foreground";
    expect(cn(classes)).toBe(classes);
  });
});
