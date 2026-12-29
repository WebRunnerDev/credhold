import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "credhold-i18n-"));
  await cp(repo("apps/web/src/i18n"), join(root, "i18n"), { recursive: true });
  const config = { extends: repo("tsconfig.base.json"), include: ["i18n"] };
  await writeFile(join(root, "tsconfig.json"), JSON.stringify(config));
});
afterEach(() => rm(root, { recursive: true }));

/** Adds an area to a dictionary, without the type that would tie it to the other one. */
async function addArea(language: string, code: string) {
  await writeFile(join(root, `i18n/${language}/auth.ts`), `export const auth = ${code};\n`);
  const index = join(root, `i18n/${language}/index.ts`);
  await writeFile(index, `${await readFile(index, "utf8")}export { auth } from "./auth";\n`);
}

/** What the type checker says about the dictionaries; nothing when they match. */
const typeErrors = () =>
  new Promise<string>((resolve) => {
    execFile(repo("node_modules/.bin/tsc"), ["--project", root], (_, stdout) => resolve(stdout));
  });

it("lets through an area with the same keys in both languages", async () => {
  await addArea("en", '{ signIn: "Sign in" }');
  await addArea("ru", '{ signIn: "Войти" }');

  expect(await typeErrors()).toBe("");
});

it.each(["en", "ru"])("refuses an area that only %s has", async (language) => {
  await addArea(language, '{ signIn: "Sign in" }');

  expect(await typeErrors()).toContain("'auth' is missing");
});

it.each([
  ["en", "ru"],
  ["ru", "en"],
])("refuses a key that %s has and %s has not", async (language, other) => {
  await addArea(language, '{ signIn: "Sign in", onlyHere: "One" }');
  await addArea(other, '{ signIn: "Sign in" }');

  expect(await typeErrors()).toContain("'onlyHere' is missing");
});
