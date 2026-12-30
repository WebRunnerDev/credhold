import type { VaultRecord } from "@credhold/crypto";
import type { Language } from "../i18n/languages";

/** The records of the list, in its order. Those in the trash and in the archive are not in it. */
export function listRecords(records: VaultRecord[], language: Language): VaultRecord[] {
  const { compare } = new Intl.Collator(language, { numeric: true });
  return records
    .filter(({ deletedDate, archivedDate }) => !deletedDate && !archivedDate)
    .sort((a, b) => compare(a.name, b.name));
}

/** The same letter may be saved as one character or as two. */
const simplify = (text: string) => text.normalize("NFC").toLowerCase();

/** The records with this text in the name, the username or an address. Nothing leaves the browser. */
export function searchRecords(records: VaultRecord[], query: string): VaultRecord[] {
  const wanted = simplify(query.trim());
  if (!wanted) return records;
  return records.filter(({ name, login }) =>
    [name, login?.username, ...(login?.uris ?? []).map(({ uri }) => uri)].some(
      (text) => text && simplify(text).includes(wanted),
    ),
  );
}
