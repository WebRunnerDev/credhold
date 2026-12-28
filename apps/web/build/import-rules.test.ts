import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "credhold-lint-"));
  // The second one because biome.json tells Biome to read it.
  for (const file of ["biome.json", ".gitignore"]) await copyFile(repo(file), join(root, file));
});
afterEach(() => rm(root, { recursive: true }));

/** The rules about imports that these files break, as `bun run lint` finds them. */
async function brokenRules(files: Record<string, string>): Promise<string[]> {
  for (const [file, code] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), code);
  }
  const args = ["lint", "--error-on-warnings", "--reporter=json"];
  const [failed, output] = await new Promise<[boolean, string]>((resolve) => {
    execFile(repo("node_modules/.bin/biome"), args, { cwd: root }, (error, stdout) =>
      resolve([error !== null, stdout]),
    );
  });
  const { diagnostics } = JSON.parse(output) as { diagnostics: { category: string }[] };
  const rules = diagnostics.map(({ category }) => category).filter((rule) => /Import/.test(rule));
  // Otherwise CI would pass whatever is reported.
  if (rules.length > 0) expect(failed).toBe(true);
  return [...new Set(rules)];
}

const RESTRICTED = ["lint/style/noRestrictedImports"];
const CYCLE = ["lint/suspicious/noImportCycles"];

describe("the server package in the code of the pages", () => {
  it.each([
    ["a page", "apps/web/src/routes/index.tsx"],
    ["a component", "apps/web/src/components/ui/button.tsx"],
    ["the vault client", "apps/web/src/vault-client/server.ts"],
  ])("is refused in %s", async (_, file) => {
    expect(await brokenRules({ [file]: 'export { app } from "@credhold/server";\n' })).toEqual(
      RESTRICTED,
    );
  });

  it.each([
    ["another export", 'export { SERVER_PREFIXES } from "@credhold/server/prefixes";'],
    ["a type", 'export type { app } from "@credhold/server";'],
    ["a path", 'export { app } from "../../../../packages/server/src/app";'],
    ["a dynamic import", 'export const load = () => import("@credhold/server");'],
  ])("is refused as %s", async (_, code) => {
    expect(await brokenRules({ "apps/web/src/routes/index.tsx": `${code}\n` })).toEqual(RESTRICTED);
  });

  it("is let into the Worker entry", async () => {
    const code = 'export { app } from "@credhold/server";\n';

    expect(await brokenRules({ "apps/web/src/worker.ts": code })).toEqual([]);
  });
});

describe("an import cycle in the server", () => {
  it.each([
    ["values", 'import { b } from "./vault/b";\nexport const a = () => b;\n'],
    [
      "a type",
      'import type { b } from "./vault/b";\nexport const a = (value: typeof b) => value;\n',
    ],
  ])("is refused when it goes through %s", async (_, code) => {
    const files = {
      "packages/server/src/a.ts": code,
      "packages/server/src/vault/b.ts": 'import { a } from "../a";\nexport const b = () => a;\n',
    };

    expect(await brokenRules(files)).toEqual(CYCLE);
  });
});
