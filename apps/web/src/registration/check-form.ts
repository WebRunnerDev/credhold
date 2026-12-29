import { isLongEnough, type PasswordVerdict } from "../vault-client/new-password";

export interface FormValues {
  email: string;
  name: string;
  masterPassword: string;
  repeatedPassword: string;
  isWarningConfirmed: boolean;
}

/** What is wrong with the fields that have to be corrected. */
export interface Faults {
  email?: "incomplete" | "too-long";
  name?: "too-long";
  masterPassword?: Exclude<PasswordVerdict, "good">;
  repeatedPassword?: "different";
  isWarningConfirmed?: "missing";
}

// The same as on the server, accounts/account-data.ts in packages/server/src: it names a field that it
// refuses only in English.
const EMAIL = /^[^\s@]+@[^\s@]+$/;
export const MAX_EMAIL_LENGTH = 256;
export const MAX_NAME_LENGTH = 50;

/** Everything that can be told without the encryption, which how easy a password is to guess cannot. */
export function checkForm(values: FormValues): Faults {
  const { name, masterPassword, repeatedPassword, isWarningConfirmed } = values;
  const email = values.email.trim();
  const faults: Faults = {};
  if (!EMAIL.test(email)) faults.email = "incomplete";
  else if (email.length > MAX_EMAIL_LENGTH) faults.email = "too-long";
  if (name.trim().length > MAX_NAME_LENGTH) faults.name = "too-long";
  if (!isLongEnough(masterPassword)) faults.masterPassword = "too-short";
  if (repeatedPassword !== masterPassword) faults.repeatedPassword = "different";
  if (!isWarningConfirmed) faults.isWarningConfirmed = "missing";
  return faults;
}
