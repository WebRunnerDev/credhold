export type VaultClientErrorCode =
  /** The server refuses both in the same words, so that nobody learns who has an account. */
  | "wrong-email-or-password"
  /** The password does not open the account that is signed in. */
  | "wrong-master-password"
  /** The email allowlist does not have the email. */
  | "email-not-allowed"
  /**
   * The email passed the allowlist when the registration began and was refused when it ended: it is
   * registered already or, far less likely, has just left the list. The server does not say which.
   */
  | "email-taken"
  /** The last request of a registration got no answer: the account may exist or not. */
  | "registration-unconfirmed"
  /** The password is right, and the server also wants a code, which this client cannot ask for yet. */
  | "second-factor-required"
  /** Too many attempts came from this address of late. */
  | "too-many-attempts"
  /** Nobody is signed in, or not on this device any more. The saved tokens are of no use. */
  | "signed-out"
  /** There are no keys in memory, or they were wiped before the work was done. */
  | "locked"
  /** The password is right, and the keys of the account cannot be read. */
  | "unreadable-account"
  /** The browser could not load the crypto package. */
  | "crypto-not-loaded"
  /** The record was changed on another device after this client read it. */
  | "out-of-date"
  /** The server has no such record any more. */
  | "record-gone"
  /** The record takes more room than the server gives to one. */
  | "record-too-large"
  /** No answer from the server. */
  | "network"
  /** Any other refusal, a failure of the server, or an answer that makes no sense. */
  | "server";

/** Why the vault client could not do what it was asked to. Carries no passwords, tokens or keys. */
export class VaultClientError extends Error {
  override name = "VaultClientError";

  constructor(
    readonly code: VaultClientErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export const locked = () => new VaultClientError("locked", "The vault is locked");
