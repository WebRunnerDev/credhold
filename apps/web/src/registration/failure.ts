import { VaultClientError } from "../vault-client/errors";

const FAILURES = [
  "email-not-allowed",
  "email-taken",
  "network",
  "registration-unconfirmed",
  "crypto-not-loaded",
  "too-many-attempts",
  "server",
] as const;
export type Failure = (typeof FAILURES)[number] | "unexpected";

export const failureOf = (error: unknown): Failure =>
  (error instanceof VaultClientError && FAILURES.find((code) => code === error.code)) ||
  "unexpected";

/** These two stand for a fault of the email: another one is needed, not another attempt. */
export const isAboutEmail = (failure?: Failure) =>
  failure === "email-not-allowed" || failure === "email-taken";

/** Their texts say that there is no account, which the browser cannot know after a lost answer. */
const DENIES_ACCOUNT: readonly Failure[] = ["network", "server", "unexpected"];

/** The emails that may have an account by now, because the last request for it got no answer. */
export class UnconfirmedEmails {
  readonly #emails = new Set<string>();

  /** What to tell of a failed attempt, given how the earlier ones for the same email ended. */
  failureToShow(email: string, failure: Failure): Failure {
    // As the server compares them.
    const address = email.trim().toLowerCase();
    if (failure === "registration-unconfirmed") this.#emails.add(address);
    // The server has given its answer about this email.
    if (isAboutEmail(failure)) this.#emails.delete(address);
    const mayExist = this.#emails.has(address);
    return mayExist && DENIES_ACCOUNT.includes(failure) ? "registration-unconfirmed" : failure;
  }
}
