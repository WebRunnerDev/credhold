import { z } from "zod";
import type { User } from "../db/schema";
import { inEitherCase } from "../http/field-names";
import { folderRequest, readFolderRequest } from "./folder-request";
import type { VaultImport } from "./import";
import { eachItem } from "./import-faults";
import { readRecordRequest, recordRequest } from "./record-request";

// The import follows Vaultwarden 1.38.0 (src/api/core/ciphers.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

/**
 * A list with no more items than bitwarden.com takes in one import. The number is checked before the
 * items: reading many tiny ones would take far more memory than the body itself.
 */
const listOf = <Schema extends z.ZodType>(item: Schema, max: number) =>
  z.array(z.unknown()).max(max, `An import may have at most ${max} of them`).pipe(z.array(item));

/** Positions in the lists of the same request. */
const relationship = inEitherCase(z.object({ key: z.int().min(0), value: z.int().min(0) }));

export const importRequest = z.object({
  ciphers: listOf(inEitherCase(recordRequest), 7000),
  folders: listOf(inEitherCase(folderRequest), 2000),
  folderRelationships: listOf(relationship, 7000),
});

/**
 * What the request asks to import. As in the official server and in Vaultwarden, of two folders for
 * one record the later one counts, and a relationship with a position that is not in the lists means
 * nothing: importers in the clients write it before they know whether the record will follow.
 */
export function readImportRequest(request: z.infer<typeof importRequest>, user: User): VaultImport {
  const folderOf = new Map(request.folderRelationships.map(({ key, value }) => [key, value]));
  return {
    folders: eachItem("folders", request.folders, (folder) => ({
      id: folder.id,
      content: readFolderRequest(folder),
    })),
    records: eachItem("ciphers", request.ciphers, (record, index) => {
      const {
        type,
        content,
        favorite = false,
        archivedAt = null,
      } = readRecordRequest(record, user);
      return { type, content, favorite, archivedAt, folder: folderOf.get(index) };
    }),
  };
}
