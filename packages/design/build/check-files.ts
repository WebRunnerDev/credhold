import { glob, readFile } from "node:fs/promises";
import { matchesGlob } from "node:path";
import { classChecker } from "./classes";
import { checkCss, type Finding } from "./css-code";
import { readDesign } from "./design-file";
import { CONFIG_FILE, DESIGN_FILE, REPO } from "./paths";
import { permittedValues } from "./permitted";
import { checkTsx } from "./tsx-code";

const EXCEPTION = /design-check-ignore(-next-line)?\s+([a-z-]+)\s*:\s*\S/;

/** Finds the values in code that DESIGN.md does not have and `zsd check-code` may not see. */
export async function codeChecker() {
  const permitted = permittedValues(readDesign(await readFile(DESIGN_FILE, "utf8")));
  const classes = await classChecker(permitted);

  return (file: string, content: string): Finding[] => {
    const excepted = new Set(
      content.split("\n").flatMap((line, index) => {
        const [, nextLine, rule] = line.match(EXCEPTION) ?? [];
        return rule ? [`${rule}:${index + (nextLine ? 2 : 1)}`] : [];
      }),
    );
    const findings = file.endsWith(".css")
      ? checkCss(content, permitted, classes)
      : checkTsx(file, content, permitted, classes);
    return findings.filter(({ rule, line }) => !excepted.has(`${rule}:${line}`));
  };
}

/** Checks the code of all apps and packages under a folder. */
export async function checkFiles(root = REPO) {
  const check = await codeChecker();
  const { ignore } = JSON.parse(await readFile(CONFIG_FILE, "utf8")) as { ignore: string[] };
  const files: string[] = [];
  const findings: (Finding & { file: string })[] = [];
  for await (const file of glob("{apps,packages}/*/src/**/*.{css,ts,tsx}", { cwd: root })) {
    if (ignore.some((pattern) => matchesGlob(file, pattern))) continue;
    files.push(file);
    const content = await readFile(`${root}/${file}`, "utf8");
    findings.push(...check(file, content).map((finding) => ({ file, ...finding })));
  }
  return { files, findings };
}
