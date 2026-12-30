import { ProtocolError } from "../http/protocol-error";

/** Everything a client sends as the content of a record. See record-request.ts for what is not content. */
export type RecordContent = Record<string, unknown>;

/** The same for a folder. See folder-request.ts. */
export type FolderContent = Record<string, unknown>;

/**
 * D1 takes 2,000,000 bytes for a row: https://developers.cloudflare.com/d1/platform/limits/. The
 * columns beside the content take under 200 of them.
 */
const MAX_CONTENT_BYTES = 2_000_000 - 1000;

/**
 * The limit for a request with the content of a record or a folder: escapes and spaces take more room
 * in a body than in the vault.
 */
export const MAX_CONTENT_BODY_BYTES = 2 * MAX_CONTENT_BYTES;

/**
 * The limit for an import, and for a rotation of the keys, which has the whole vault. 2000 logins
 * take about 3 MB, and 7000, the most that an import may have, about 10 MB. While it is read, checked
 * and sent to D1, it takes several times its size in memory, and a Worker has 128 MB:
 * https://developers.cloudflare.com/workers/platform/limits/#memory.
 */
export const MAX_VAULT_BODY_BYTES = 16_000_000;

export function checkSize(what: "record" | "folder", content: RecordContent | FolderContent): void {
  if (new TextEncoder().encode(JSON.stringify(content)).length > MAX_CONTENT_BYTES) {
    // Not 413: the Android app shows the message of a 400 only.
    throw new ProtocolError(`The ${what} is too large to be stored`);
  }
}
