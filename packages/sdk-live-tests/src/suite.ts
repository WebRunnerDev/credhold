import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SDK = "@bitwarden/sdk-internal";
const cryptoPackage = fileURLToPath(new URL("../../crypto/", import.meta.url));

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

export interface SdkBuild {
  version: string;
  /** The commit of bitwarden/sdk-internal that the npm package was built from. */
  commit: string;
}

/** What an installed SDK package says about itself. */
function readBuild(folder: string): SdkBuild {
  return {
    version: readJson(join(folder, "package.json")).version,
    commit: readFileSync(join(folder, "VERSION"), "utf8").trim(),
  };
}

const installedSdk = join(cryptoPackage, "node_modules", SDK);

/** The SDK that packages/crypto pins, as installed from the lockfile. */
export function pinnedSdk(): SdkBuild {
  const pinned = readJson(join(cryptoPackage, "package.json")).dependencies[SDK];
  const build = readBuild(installedSdk);
  if (build.version !== pinned) {
    throw new Error(`packages/crypto pins ${SDK} ${pinned}, but ${build.version} is installed`);
  }
  return build;
}

/** Fails unless the suite is of the same commit as the pinned SDK. */
export function checkSuiteCommit(checkout: string, sdk: SdkBuild): void {
  const git = spawnSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" });
  const commit = git.stdout?.trim();
  if (git.status !== 0) throw new Error(`${checkout} is not a checkout of bitwarden/sdk-internal`);
  if (commit !== sdk.commit) {
    throw new Error(
      `The suite is at ${commit}, but the pinned ${SDK} ${sdk.version} was built from ${sdk.commit}`,
    );
  }
}

/** Fails unless the SDK that the suite will load is the pinned one. */
export function checkSuiteSdk(suite: string, sdk: SdkBuild): void {
  const loaded = readBuild(join(suite, "node_modules", SDK));
  if (loaded.version !== sdk.version || loaded.commit !== sdk.commit) {
    throw new Error(
      `The suite would load ${SDK} ${loaded.version} (${loaded.commit}), not the pinned ${sdk.version}`,
    );
  }
}

function run(command: string, args: string[], cwd: string): void {
  const { status, error } = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (status !== 0) throw error ?? new Error(`${command} ${args.join(" ")} failed`);
}

/** Puts the pinned SDK where the suite expects its own build, and installs and type-checks the suite. */
export function prepareSuite(checkout: string, sdk: SdkBuild): string {
  checkSuiteCommit(checkout, sdk);
  const suite = join(checkout, "e2e/wasm");
  cpSync(installedSdk, join(checkout, "crates/bitwarden-wasm-internal/npm"), {
    recursive: true,
    dereference: true,
    force: true,
  });
  run("npm", ["ci", "--no-audit", "--no-fund"], suite);
  checkSuiteSdk(suite, sdk);
  run("npm", ["run", "typecheck"], suite);
  return suite;
}

export interface TestResult {
  name: string;
  status: string;
  seconds: number;
}

export interface LiveRun {
  tests: TestResult[];
  /** Null if Vitest was killed. Other than 0 also when every test passed but something else broke. */
  exitCode: number | null;
}

/** What Vitest's JSON reporter writes, as far as we read it. */
interface VitestReport {
  testResults: {
    assertionResults: { fullName: string; status: string; duration?: number | null }[];
  }[];
}

export function readReport(report: VitestReport): TestResult[] {
  return report.testResults.flatMap(({ assertionResults }) =>
    assertionResults.map(({ fullName, status, duration }) => ({
      name: fullName,
      status,
      seconds: (duration ?? 0) / 1000,
    })),
  );
}

/** Runs the live tests of the suite, unmodified, on one account. */
export function runLiveTests(
  suite: string,
  settings: { server: string; email: string; password: string; clientVersion: string },
): LiveRun {
  const folder = mkdtempSync(join(tmpdir(), "sdk-live-tests-"));
  const reportFile = join(folder, "report.json");
  try {
    const { status } = spawnSync(
      join(suite, "node_modules/.bin/vitest"),
      [
        ...["run", "--mode", "live", "--reporter=verbose", "--reporter=json"],
        `--outputFile.json=${reportFile}`,
      ],
      {
        cwd: suite,
        stdio: "inherit",
        env: {
          ...process.env,
          BW_LIVE_SERVER_URL: settings.server,
          BW_LIVE_EMAIL: settings.email,
          BW_LIVE_PASSWORD: settings.password,
          BW_LIVE_CLIENT_VERSION: settings.clientVersion,
        },
      },
    );
    // Read whatever the exit code was: the report tells which test failed.
    return { tests: readReport(readJson(reportFile)), exitCode: status };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
