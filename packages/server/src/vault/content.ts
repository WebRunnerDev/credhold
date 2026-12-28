import { ProtocolError } from "../http/protocol-error";

/** Everything a client sends as the content of a record. See record-request.ts for what is not content. */
export type RecordContent = Record<string, unknown>;

/** The same for a folder. See folders.routes.ts. */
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

export function checkSize(what: "record" | "folder", content: RecordContent | FolderContent): void {
  if (new TextEncoder().encode(JSON.stringify(content)).length > MAX_CONTENT_BYTES) {
    // Not 413: the Android app shows the message of a 400 only.
    throw new ProtocolError(`The ${what} is too large to be stored`);
  }
}
