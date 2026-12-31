import { randomBytes } from "node:crypto";

// What the checks of staging have in common: their steps in the log, and secrets kept out of it.

/** Never printed, whatever fails. */
const secrets: string[] = [];

export const keepSecret = (secret: string) => {
  secrets.push(secret);
  return secret;
};

export const newSecret = () => keepSecret(randomBytes(24).toString("base64url"));

const withoutSecrets = (text: string) =>
  secrets.reduce((clean, secret) => clean.replaceAll(secret, "***"), text);

export async function step<Result>(
  name: string,
  work: () => Result | Promise<Result>,
): Promise<Result> {
  const start = performance.now();
  try {
    const result = await work();
    console.log(`ok      ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
    return result;
  } catch (error) {
    console.log(`FAILED  ${name}`);
    throw error;
  }
}

/** Runs a whole check. A failure is printed without the secrets, and fails the process. */
export async function runCheck(check: () => Promise<void>) {
  try {
    await check();
  } catch (error) {
    // Not the error itself, whose fields would be printed as they are.
    console.error(
      withoutSecrets(error instanceof Error ? (error.stack ?? error.message) : `${error}`),
    );
    process.exitCode = 1;
  }
}
