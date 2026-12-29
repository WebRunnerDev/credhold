/** What stops a new master password, or "good". */
export type PasswordVerdict = "too-short" | "easy-to-guess" | "good";

export const MIN_LENGTH = 12;

/**
 * Of 4. The official clients warn below it too. By zxcvbn it holds out against someone who has stolen
 * the database and hashes guesses slowly, as Argon2id makes them.
 */
export const SUFFICIENT_SCORE = 3;

/** In characters as the user sees most of them, not in units of UTF-16. */
export const lengthOf = (password: string) => [...password].length;

export const isLongEnough = (password: string) => lengthOf(password) >= MIN_LENGTH;
