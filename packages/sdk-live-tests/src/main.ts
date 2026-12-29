// Runs the live tests of the Bitwarden SDK against the server at SERVER_URL. How to use it: "Tests of
// the Bitwarden SDK" in the README.
import { appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Crypto, KdfType, loadCrypto } from "@credhold/crypto";
import { importRequest, leftOut, registrationFor } from "./account";
import { parseServerAddress } from "./address";
import { CLIENT_VERSION, importVault, oneLine, RefusedError, register } from "./server";
import { pinnedSdk, prepareSuite, runLiveTests } from "./suite";
import { didPass, type Outcome, summary } from "./summary";
import { readVectors, type Vector } from "./vectors";

/** The fewest PBKDF2 iterations that servers let a new account have. */
const MIN_PBKDF2_ITERATIONS = 600_000;

async function testAccount(
  crypto: Crypto,
  { suite, server, email }: { suite: string; server: string; email: string },
  { account, vault }: Vector,
): Promise<Omit<Outcome, "account" | "seconds">> {
  if (!account) return { status: "skipped", note: "no master password to sign in with" };
  const { kdf } = account.masterPasswordUnlock;
  const registration = await registrationFor(crypto, account, email);
  try {
    await register(server, registration);
  } catch (error) {
    const weak = kdf.kdfType === KdfType.Pbkdf2 && kdf.iterations < MIN_PBKDF2_ITERATIONS;
    if (!weak || !(error instanceof RefusedError)) throw error;
    return { status: "skipped", note: `registration refused, as expected: ${error.message}` };
  }
  await importVault(server, registration, importRequest(vault));

  const tests = runLiveTests(suite, {
    server,
    email,
    password: account.masterPassword,
    clientVersion: CLIENT_VERSION,
  });
  const missing = leftOut(vault);
  const notes = [
    missing && `not imported: ${missing}`,
    !tests.length && "no test ran, see the log",
  ];
  return {
    status: didPass(tests) ? "passed" : "failed",
    note: notes.filter(Boolean).join("; "),
    tests,
  };
}

async function main() {
  const server = parseServerAddress(process.env.SERVER_URL);
  if (!process.env.SDK_CHECKOUT) {
    throw new Error("SDK_CHECKOUT must be the full path of a checkout of bitwarden/sdk-internal");
  }
  const checkout = resolve(process.env.SDK_CHECKOUT);
  // The emails of one run share a tag, so that a server with an email allowlist can list them first.
  const tag = process.env.ACCOUNT_TAG || crypto.randomUUID().slice(0, 8);
  if (!/^[a-z0-9-]{1,40}$/.test(tag)) throw new Error("ACCOUNT_TAG may have only a-z, 0-9 and -");

  const sdk = pinnedSdk();
  const suite = prepareSuite(checkout, sdk);
  const sdkCrypto = await loadCrypto();
  const outcomes: Outcome[] = [];
  for (const vector of readVectors(join(checkout, "test-vectors/users"))) {
    const email = `sdk-tests-${tag}-${vector.name}@example.com`;
    console.log(`\n=== ${vector.name}`);
    const start = performance.now();
    const outcome = await testAccount(sdkCrypto, { suite, server, email }, vector).catch(
      (error): Omit<Outcome, "account" | "seconds"> => ({
        status: "failed",
        note: oneLine(String(error)),
      }),
    );
    const seconds = (performance.now() - start) / 1000;
    outcomes.push({ account: vector.name, seconds, ...outcome });
  }

  const text = summary({ server, sdk, outcomes });
  console.log(`\n${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  const failed = outcomes.some(({ status }) => status === "failed");
  if (failed || !outcomes.some(({ status }) => status === "passed")) process.exitCode = 1;
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
