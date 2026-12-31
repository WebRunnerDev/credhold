import type { Dictionary } from "../i18n/dictionaries";
import type { RecordDraft } from "./draft";

/** What a question about the draft calls it: by the name in the list, or by what it is. */
export function nameOf({ type, original, values }: RecordDraft, text: Dictionary["recordForm"]) {
  const name = original ? original.name : values.name.trim();
  if (name) return text.called.name(name);
  return text.called[original ? "unnamed" : "new"][type];
}
