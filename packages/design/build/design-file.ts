import { parse, stringify } from "yaml";

interface Typography {
  fontFamily: string;
  fontSize: string;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: string;
}

/** The part of DESIGN.md that our own code reads. The tool of the plugin checks the rest. */
export interface Design {
  colors: Record<string, string>;
  typography: Record<string, Typography>;
  rounded: Record<string, string>;
  spacing: Record<string, string>;
  "x-zsd": {
    implementation: { "shadcn-map": Record<string, string> };
    layout: Record<string, string>;
    breakpoints: Record<string, string>;
    border: Record<string, string>;
    accessibility: Record<string, string>;
    elevation: Record<string, string>;
    modes: Record<string, { colors: Record<string, string> }>;
    "background-field"?: unknown;
    motion: Record<string, unknown> & { effects: Record<string, Record<string, string>> };
  };
}

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;

export function readDesign(content: string): Design {
  const [, yaml] = content.match(FRONT_MATTER) ?? [];
  if (!yaml) throw new Error("DESIGN.md has no front matter");
  return parse(yaml);
}

/** The same file with other data in front of the text. */
export const withDesign = (content: string, design: Design) =>
  content.replace(FRONT_MATTER, () => `---\n${stringify(design)}---\n`);
