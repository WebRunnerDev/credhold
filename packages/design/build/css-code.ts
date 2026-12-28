import { parse } from "postcss";
import type { ClassChecker } from "./classes";
import { checkDeclaration, checkMedia, type Problem } from "./declarations";
import type { Permitted } from "./permitted";

export interface Finding extends Problem {
  line: number;
}

/** Checks a stylesheet. */
export function checkCss(content: string, permitted: Permitted, classes: ClassChecker): Finding[] {
  const findings: Finding[] = [];
  const add = (line = 1, problems: Problem[] = []) =>
    findings.push(...problems.map((problem) => ({ line, ...problem })));
  const root = parse(content);
  root.walkDecls(({ prop, value, source }) => {
    add(source?.start?.line, checkDeclaration(prop.toLowerCase(), value, permitted));
  });
  root.walkAtRules(({ name, params, source }) => {
    if (name === "media") add(source?.start?.line, checkMedia(params, permitted));
    if (name === "apply") {
      const names = params.split(/\s+/).filter((text) => text && text !== "!important");
      add(source?.start?.line, names.flatMap(classes.check));
    }
  });
  return findings;
}
