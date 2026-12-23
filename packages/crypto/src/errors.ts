/** The master password does not open the account. */
export class WrongMasterPasswordError extends Error {
  override name = "WrongMasterPasswordError";
}

/**
 * Some of the encrypted data cannot be read: it is damaged, was encrypted with another key, or is in
 * a format that the pinned SDK does not know. Nothing of it is returned, because a record with a
 * field missing would lose that field for good when it is saved.
 */
export class UnreadableDataError extends Error {
  override name = "UnreadableDataError";
}
