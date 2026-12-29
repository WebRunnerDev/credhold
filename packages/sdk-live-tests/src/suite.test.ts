import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSuiteCommit, checkSuiteSdk, pinnedSdk, readReport, runLiveTests } from "./suite";
import { didPass, testedOutcome } from "./summary";

const sdk = pinnedSdk();

describe("the suite has to be of the commit that the pinned SDK was built from", () => {
  // Any checkout will do; this repository is one.
  const checkout = import.meta.dirname;
  const head = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" });

  it("takes the same commit", () => {
    expect(() => checkSuiteCommit(checkout, { ...sdk, commit: head.trim() })).not.toThrow();
  });

  it("refuses another commit, and names both", () => {
    expect(() => checkSuiteCommit(checkout, sdk)).toThrow(
      new RegExp(`${head.trim()}.*${sdk.commit}`),
    );
  });
});

describe("the SDK that the suite loads has to be the pinned one", () => {
  let suite: string;
  beforeEach(() => {
    suite = mkdtempSync(join(tmpdir(), "suite-"));
  });
  afterEach(() => rmSync(suite, { recursive: true }));

  function install(version: string, commit: string) {
    const folder = join(suite, "node_modules/@bitwarden/sdk-internal");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "package.json"), JSON.stringify({ version }));
    writeFileSync(join(folder, "VERSION"), `${commit}\n`);
  }

  it("takes the pinned one", () => {
    install(sdk.version, sdk.commit);
    expect(() => checkSuiteSdk(suite, sdk)).not.toThrow();
  });

  it.each([
    ["version", "0.2.0-main.1", sdk.commit],
    ["commit", sdk.version, "0".repeat(40)],
  ])("refuses another %s", (_, version, commit) => {
    install(version, commit);
    expect(() => checkSuiteSdk(suite, sdk)).toThrow("not the pinned");
  });
});

it("does not take a run whose tests were skipped, or that had none, for a success", () => {
  const report = (...statuses: string[]) => ({
    testResults: [
      { assertionResults: statuses.map((status) => ({ fullName: "rotates", status })) },
    ],
  });
  expect(didPass(readReport(report("passed")))).toBe(true);
  expect(didPass(readReport(report("passed", "skipped")))).toBe(false);
  expect(didPass(readReport(report("passed", "failed")))).toBe(false);
  expect(didPass(readReport(report()))).toBe(false);
});

describe("a run of the suite by Vitest", () => {
  const passing = 'import { it } from "vitest";\nit("rotates", () => {});\n';
  const settings = { server: "", email: "", password: "", clientVersion: "" };
  let suite: string;
  beforeEach(() => {
    suite = mkdtempSync(join(tmpdir(), "suite-"));
    const modules = fileURLToPath(new URL("../../../node_modules/", import.meta.url));
    mkdirSync(join(suite, "node_modules/.bin"), { recursive: true });
    symlinkSync(join(modules, "vitest"), join(suite, "node_modules/vitest"));
    symlinkSync(join(modules, "vitest/vitest.mjs"), join(suite, "node_modules/.bin/vitest"));
    writeFileSync(join(suite, "package.json"), '{ "type": "module" }');
  });
  afterEach(() => rmSync(suite, { recursive: true }));

  function outcome(files: Record<string, string>) {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(suite, name), text);
    return testedOutcome(runLiveTests(suite, settings), "");
  }

  it("passes when Vitest does", () => {
    expect(outcome({ "a.test.ts": passing })).toMatchObject({
      status: "passed",
      note: "",
      tests: [{ name: "rotates", status: "passed" }],
    });
  });

  it.each([
    [
      "an error outside the tests",
      {
        "a.test.ts": `${passing}setTimeout(() => { throw new Error("late"); });\nit("waits", () => new Promise((done) => setTimeout(done, 100)));\n`,
      },
    ],
    [
      "a file that does not load",
      { "a.test.ts": passing, "b.test.ts": 'throw new Error("broken");\n' },
    ],
  ])("fails on %s, and still lists the tests that passed", (_, files) => {
    const { status, note, tests } = outcome(files);
    expect({ status, note }).toEqual({
      status: "failed",
      note: "Vitest failed outside a test, see the log",
    });
    expect(tests).toContainEqual(expect.objectContaining({ name: "rotates", status: "passed" }));
  });
});
