import { glob, readFile } from "node:fs/promises";
import { matchesGlob } from "node:path";
import { classChecker } from "./classes";
import { checkText, type Finding, permittedValues } from "./code-rules";
import { readDesign } from "./design-file";
import { CONFIG_FILE, DESIGN_FILE, REPO } from "./paths";

/** Checks the same files as `zsd check-code` does, as far as they are the code of a page. */
export async function checkFiles(root = REPO): Promise<(Finding & { file: string })[]> {
  const permitted = permittedValues(readDesign(await readFile(DESIGN_FILE, "utf8")));
  const { ignore } = JSON.parse(await readFile(CONFIG_FILE, "utf8")) as { ignore: string[] };
  const unknownClasses = await classChecker();
  const findings: (Finding & { file: string })[] = [];
  for await (const file of glob("{apps,packages}/*/src/**/*.{css,html,ts,tsx}", { cwd: root })) {
    if (ignore.some((pattern) => matchesGlob(file, pattern))) continue;
    const content = await readFile(`${root}/${file}`, "utf8");
    const found = checkText(content, permitted);
    // Tailwind itself refuses an unknown class in a CSS file.
    if (!file.endsWith(".css")) found.push(...unknownClasses(content));
    findings.push(...found.map((finding) => ({ file, ...finding })));
  }
  return findings;
}
