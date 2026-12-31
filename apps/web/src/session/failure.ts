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

const SAVE_FAILURES = [
  "out-of-date",
  "record-gone",
  "record-too-large",
  "too-many-attempts",
  "network",
  "server",
] as const;

/** Why a record was not saved, or the vault not read anew, as far as the user has to know. */
export type SaveFailure = (typeof SAVE_FAILURES)[number] | "unexpected";

export const saveFailureOf = (error: unknown): SaveFailure =>
  (error instanceof VaultClientError && SAVE_FAILURES.find((code) => code === error.code)) ||
  "unexpected";

/** Whether the same attempt may succeed the next time. */
export const canRetry = (failure: Failure) =>
  !["wrong-email-or-password", "second-factor-required", "unreadable-account"].includes(failure);
