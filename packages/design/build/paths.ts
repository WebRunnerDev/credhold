import { fileURLToPath } from "node:url";

export const REPO = fileURLToPath(new URL("../../../", import.meta.url));
export const DESIGN_FILE = `${REPO}DESIGN.md`;
export const THEME_FILE = `${REPO}packages/design/src/theme.css`;
export const STYLES_FILE = `${REPO}packages/design/src/styles.css`;
export const CONFIG_FILE = `${REPO}design-check.config.json`;
/** A copy of the zero-slop-design plugin's tool, so that CI does not need the plugin. */
export const ZSD = `${REPO}tools/zero-slop-design/zsd.mjs`;
