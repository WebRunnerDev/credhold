import { newClient } from "./account";
import type { Sdk } from "./sdk";

export interface PasswordOptions {
  /** From 5 to 128, as in the official clients. */
  length: number;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasDigits: boolean;
  /** `!@#$%^&*` */
  hasSymbols: boolean;
  /** Without 0 and O, 1, l and I. */
  hasNoLookalikes: boolean;
}

export interface GeneratedPassword {
  password: string;
  /** The strength: log2 of how many passwords these options allow. */
  bits: number;
}

/**
 * Makes a password with at least one character of every set that is on. The SDK draws them from the
 * random numbers of the platform, evenly. Throws if no set is on.
 */
export function generatePassword(sdk: Sdk, options: PasswordOptions): GeneratedPassword {
  const { length, hasUppercase, hasLowercase, hasDigits, hasSymbols, hasNoLookalikes } = options;
  const { client } = newClient(sdk);
  const password = client.generator().password({
    ...{ length, uppercase: hasUppercase, lowercase: hasLowercase },
    ...{ numbers: hasDigits, special: hasSymbols, avoidAmbiguous: hasNoLookalikes },
    // One of each, which is what the SDK takes for no number.
    ...{ minUppercase: undefined, minLowercase: undefined },
    ...{ minNumber: undefined, minSpecial: undefined },
  });
  const characters =
    (hasUppercase ? 26 : 0) +
    (hasLowercase ? 26 : 0) +
    (hasDigits ? 10 : 0) +
    (hasSymbols ? 8 : 0) -
    (hasNoLookalikes ? (hasUppercase ? 2 : 0) + (hasLowercase ? 1 : 0) + (hasDigits ? 2 : 0) : 0);
  return { password, bits: Math.floor(length * Math.log2(characters)) };
}
