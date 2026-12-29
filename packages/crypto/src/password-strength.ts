import type { CipherId } from "@bitwarden/sdk-internal";
import { newClient } from "./account";
import type { Sdk } from "./sdk";

/** From 0, guessed at once, to 4, very hard to guess: the scale of zxcvbn. */
export type PasswordScore = 0 | 1 | 2 | 3 | 4;

export interface PasswordToScore {
  password: string;
  /** What a guesser would try first, such as the email and the name of the owner. */
  known: string[];
}

const normalize = (text: string) => text.trim().toLowerCase();

/** Scores a password on this device: the SDK has zxcvbn in it and needs no open account for that. */
export async function scorePassword(
  sdk: Sdk,
  { password, known }: PasswordToScore,
): Promise<PasswordScore> {
  // zxcvbn takes an address apart, and for the sum of the parts it finds a whole one strong.
  if (known.some((text) => normalize(text) === normalize(password))) return 0;
  const { client } = newClient(sdk);
  // The SDK takes one user name and splits it into words, of an address only those before the @.
  const username = known.join(" ").replaceAll("@", " ");
  const id = crypto.randomUUID() as unknown as CipherId;
  const [risk] = await client
    .vault()
    .cipher_risk()
    // The other check of the SDK would ask an outside service about the password.
    .compute_risk([{ id, password, username }], { checkExposed: false });
  if (!risk) throw new Error("The SDK did not score the password");
  return risk.password_strength as PasswordScore;
}
