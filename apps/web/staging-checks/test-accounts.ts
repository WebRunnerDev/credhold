import { emailFor } from "../../../packages/sdk-live-tests/src/account";
import { readVectors } from "../../../packages/sdk-live-tests/src/vectors";

// The test accounts of the checks that run after a deployment to staging. Registration there is by
// the allowlist, so their emails are put on it before a run, and removed with the accounts after it.
// This file only prints the SQL: Wrangler runs it, in a step that runs nothing else.

/** What the emails begin with, one for each check. A new check needs its own here. */
const CHECKS = ["sdk-tests", "bw-tests", "web-tests"];

/** The email that the scenario of the `bw` CLI registers. The accounts of one run share a tag. */
export const bwEmail = (tag: string) => `bw-tests-${tag}-cli@example.com`;

/** The email that the scenario of the web registers. */
export const webEmail = (tag: string) => `web-tests-${tag}-browser@example.com`;

const IS_TEST_EMAIL = new RegExp(
  `^(${CHECKS.join("|")})-staging-[0-9]+-[0-9]+-[a-z0-9-]+@example\\.com$`,
);

/**
 * The same emails, whichever run they are from, to also remove what a cancelled run has left: two
 * runs never overlap (`concurrency` in deploy.yml). Nobody receives mail at example.com (RFC 2606).
 */
const WHERE_TEST_EMAIL = `WHERE ${CHECKS.map(
  (check) => `email GLOB '${check}-staging-[0-9]*-[0-9]*-*@example.com'`,
).join(" OR ")}`;

/** Removes the test accounts, one statement a line. Their other rows go with those in `users`. */
export const removeSql = () =>
  // The allowlist first, so that no request still under way registers one of them again.
  ["email_allowlist", "users"]
    .map((table) => `DELETE FROM ${table} ${WHERE_TEST_EMAIL} RETURNING email;`)
    .join("\n");

/** Lets the emails register, after removing what earlier runs have left. */
export function allowSql(emails: string[]): string {
  const wrong = emails.find((email) => !IS_TEST_EMAIL.test(email));
  if (wrong !== undefined) throw new Error(`Not a test email of a run on staging: ${wrong}`);
  const rows = emails.map((email) => `('${email}')`).join(", ");
  return `${removeSql()}\nINSERT INTO email_allowlist (email) VALUES ${rows};`;
}

if (import.meta.main) {
  const [command, tag, vectors] = process.argv.slice(2);
  if (command === "remove") {
    console.log(removeSql());
  } else if (command === "allow" && tag && vectors) {
    const sdkEmails = readVectors(vectors).map(({ name }) => emailFor(tag, name));
    console.log(allowSql([...sdkEmails, bwEmail(tag), webEmail(tag)]));
  } else {
    throw new Error(
      "Usage: test-accounts.ts remove | allow <tag> <folder of the SDK test vectors>",
    );
  }
}
