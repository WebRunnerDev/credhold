import { readFile, writeFile } from "node:fs/promises";
import { DESIGN_FILE, THEME_FILE } from "./paths";
import { buildTheme } from "./theme";

await writeFile(THEME_FILE, await buildTheme(await readFile(DESIGN_FILE, "utf8")));
