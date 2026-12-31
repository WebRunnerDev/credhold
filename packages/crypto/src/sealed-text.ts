import type { EncString } from "@bitwarden/sdk-internal";
import { UnreadableDataError } from "./errors";
import type { Client } from "./sdk";

// The SDK encrypts any text for us only as a name of a folder. That suits a text that has to be sealed
// right before a lock: it takes the user key and waits for nothing. Neither text is ever sent.
const NO_DATE = new Date(0).toISOString();

export const sealText = (client: Client, text: string): string =>
  client.vault().folders().encrypt({ id: undefined, name: text, revisionDate: NO_DATE }).name;

export function openText(client: Client, sealed: string): string {
  let text: string;
  try {
    const folder = { id: undefined, name: sealed as EncString, revisionDate: NO_DATE };
    text = client.vault().folders().decrypt(folder).name;
  } catch (cause) {
    throw new UnreadableDataError("The text cannot be decrypted", { cause });
  }
  // The SDK reports a damaged name as an empty one.
  if (!text) throw new UnreadableDataError("The text cannot be decrypted");
  return text;
}
