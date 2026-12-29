import type { LiveRun, SdkBuild, TestResult } from "./suite";

export interface Outcome {
  account: string;
  status: "passed" | "failed" | "skipped";
  /** Registration, import and the tests together. */
  seconds: number;
  /** Why it was skipped or failed, or what the test did not cover. */
  note: string;
  tests?: TestResult[];
}

/** The live tests skip themselves and exit with success when they are not set up. */
export const didPass = (tests: TestResult[]) =>
  tests.length > 0 && tests.every(({ status }) => status === "passed");

/** What a run of the live tests says about an account. */
export function testedOutcome({ tests, exitCode }: LiveRun, notImported: string) {
  const failedOutside = exitCode !== 0 && !tests.some(({ status }) => status === "failed");
  const notes = [
    notImported && `not imported: ${notImported}`,
    !tests.length && "no test ran, see the log",
    failedOutside && "Vitest failed outside a test, see the log",
  ];
  const status: Outcome["status"] = exitCode === 0 && didPass(tests) ? "passed" : "failed";
  return { status, note: notes.filter(Boolean).join("; "), tests };
}

export function summary({
  server,
  sdk,
  outcomes,
}: {
  server: string;
  sdk: SdkBuild;
  outcomes: Outcome[];
}): string {
  const rows = outcomes.map(({ account, status, seconds, note, tests = [] }) => {
    const list = tests.map((test) => `${test.name}: ${test.status}, ${test.seconds.toFixed(1)} s`);
    return `| ${account} | ${status} | ${seconds.toFixed(1)} s | ${list.join("<br>")} | ${note} |`;
  });
  return [
    `Live tests of the Bitwarden SDK ${sdk.version} (${sdk.commit}) against ${server}`,
    "",
    "| Account | Result | Total time | Tests | Note |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
