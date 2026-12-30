import { VaultClientError } from "../vault-client/errors";

const FAILURES = [
  "wrong-email-or-password",
  "wrong-master-password",
  "second-factor-required",
  "too-many-attempts",
  "network",
  "crypto-not-loaded",
  "unreadable-account",
  "server",
] as const;

/** Why the vault did not open, as far as the user has to know. */
export type Failure = (typeof FAILURES)[number] | "unexpected";

export const failureOf = (error: unknown): Failure =>
  (error instanceof VaultClientError && FAILURES.find((code) => code === error.code)) ||
  "unexpected";

/** Whether the same attempt may succeed the next time. */
export const canRetry = (failure: Failure) =>
  !["wrong-email-or-password", "second-factor-required", "unreadable-account"].includes(failure);
