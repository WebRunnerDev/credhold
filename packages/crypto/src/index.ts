// The only place where our clients encrypt, and the only one that may talk to the vault encryption
// SDK (ADR 0001). The server must never import it, because the server decrypts nothing: the web build
// fails if it does (apps/web/build/forbid-crypto-in-server.ts).
import {
  type AccountToOpen,
  createAccount,
  hashMasterPassword,
  type Kdf,
  type OpenAccount,
  openAccount,
  type Registration,
} from "./account";
import {
  type GeneratedPassword,
  generatePassword,
  type PasswordOptions,
} from "./password-generator";
import { type PasswordScore, type PasswordToScore, scorePassword } from "./password-strength";
import { loadSdk } from "./sdk";

export type {
  AccountKeys,
  AccountToOpen,
  Kdf,
  KdfChange,
  KdfChangeOptions,
  MasterPasswordAuthentication,
  MasterPasswordUnlock,
  OpenAccount,
  Registration,
} from "./account";
export { KdfType, NEW_ACCOUNT_KDF } from "./account";
export { UnreadableDataError, WrongMasterPasswordError } from "./errors";
export type { GeneratedPassword, PasswordOptions } from "./password-generator";
export type { PasswordScore, PasswordToScore } from "./password-strength";
export type {
  BankAccount,
  Card,
  CustomField,
  DriversLicense,
  EncryptedFolder,
  EncryptedRecord,
  Folder,
  Identity,
  Login,
  LoginUri,
  Passkey,
  Passport,
  PasswordHistoryEntry,
  SshKey,
  VaultRecord,
} from "./record-shape";
export { RecordType } from "./record-shape";

export interface Crypto {
  /**
   * Creates the keys of a new v2 account that opens with Argon2id, and returns the request that
   * registers it. Nothing is sent, and the account does not exist until the server accepts it.
   */
  createAccount(options: { email: string; masterPassword: string }): Promise<Registration>;
  /** The hash that proves the master password to the server, at sign-in and to confirm an action. */
  hashMasterPassword(options: { masterPassword: string; kdf: Kdf; salt: string }): Promise<string>;
  /**
   * Opens a v1 or v2 account. Throws `WrongMasterPasswordError`, or `UnreadableDataError` when the
   * password is right and the account's keys are not.
   */
  openAccount(account: AccountToOpen): Promise<OpenAccount>;
  /** How hard a password is to guess. Nothing is sent, and no account has to be open. */
  scorePassword(options: PasswordToScore): Promise<PasswordScore>;
  /** A new random password with these options. No account has to be open. */
  generatePassword(options: PasswordOptions): GeneratedPassword;
}

/**
 * Downloads (browser) or reads (Bun) the WASM and starts it: about 9 MB, once per page or process.
 * Everything else in this package is reached through its result.
 */
export async function loadCrypto(): Promise<Crypto> {
  const sdk = await loadSdk();
  return {
    createAccount: (options) => createAccount(sdk, options),
    hashMasterPassword: (options) => hashMasterPassword(sdk, options),
    openAccount: async (account) => openAccount(sdk, account),
    scorePassword: (options) => scorePassword(sdk, options),
    generatePassword: (options) => generatePassword(sdk, options),
  };
}
