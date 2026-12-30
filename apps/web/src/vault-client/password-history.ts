import type { PasswordHistoryEntry, VaultRecord } from "@credhold/crypto";

// As the official clients keep it: `updateModelfromExistingCipher` and `adjustPasswordHistoryLength`
// in libs/common/src/vault/services/cipher.service.ts of https://github.com/bitwarden/clients.

const MAX_ENTRIES = 5;
/** The number of the protocol for a custom field whose value is hidden. */
const HIDDEN = 1;

/**
 * The edited record with what it replaces of the original: the password, and every hidden custom
 * field with a name. Whoever saves a new value by mistake can still find the old one.
 */
export function withHistory(record: VaultRecord, original: VaultRecord, now: Date): VaultRecord {
  const lastUsedDate = now.toISOString();
  const replaced: PasswordHistoryEntry[] = [];
  const result = { ...record };

  if (record.login && original.login) {
    const { password, passwordRevisionDate } = original.login;
    const isReplaced = Boolean(password) && password !== record.login.password;
    if (password && isReplaced) replaced.unshift({ password, lastUsedDate });
    result.login = { ...record.login };
    const revised = isReplaced ? lastUsedDate : passwordRevisionDate;
    if (revised) result.login.passwordRevisionDate = revised;
    else delete result.login.passwordRevisionDate;
  }
  for (const { type, name, value } of original.fields ?? []) {
    if (type !== HIDDEN || !name || !value) continue;
    const after = record.fields?.find((field) => field.type === HIDDEN && field.name === name);
    if (after?.value !== value) replaced.unshift({ password: `${name}: ${value}`, lastUsedDate });
  }

  const history = [...replaced, ...(original.passwordHistory ?? [])].slice(0, MAX_ENTRIES);
  if (history.length > 0) result.passwordHistory = history;
  else delete result.passwordHistory;
  return result;
}
