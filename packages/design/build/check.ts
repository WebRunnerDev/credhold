import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { checkFiles } from "./check-files";
import { CONFIG_FILE, DESIGN_FILE, REPO, THEME_FILE, ZSD } from "./paths";
import { buildTheme } from "./theme";

const zsd = (...args: string[]) =>
  spawnSync("node", [ZSD, ...args], { cwd: REPO, stdio: "inherit" }).status === 0;

const isLinted = zsd("lint", DESIGN_FILE, "--strict");
const isClean = zsd("check-code", DESIGN_FILE, "--config", CONFIG_FILE, "--strict");

const isFresh =
  (await buildTheme(await readFile(DESIGN_FILE, "utf8"))) === (await readFile(THEME_FILE, "utf8"));
if (!isFresh) {
  console.error("theme.css is not what DESIGN.md gives. Run `bun run design:theme`.");
}

const { files, findings } = await checkFiles();
for (const { file, line, rule, text } of findings) {
  console.error(`${file}:${line} error ${rule} ${JSON.stringify(text)}: not in DESIGN.md`);
}
console.log(`Our own rules: ${files.length} files, ${findings.length} errors`);

if (!isLinted || !isClean || !isFresh || files.length === 0 || findings.length > 0)
  process.exitCode = 1;
