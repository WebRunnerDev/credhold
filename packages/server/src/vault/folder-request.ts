import { z } from "zod";
import { omitFields } from "../http/field-names";
import { ProtocolError } from "../http/protocol-error";
import type { FolderContent } from "./content";

/** Fields that are the server's to say, in lowercase. */
const NOT_CONTENT = new Set(["id", "object", "revisiondate"]);

export const folderRequest = z.looseObject({ name: z.string().nullish() });

type FolderRequest = z.infer<typeof folderRequest>;

/** The content of the folder that the request asks to save. Refuses one without a name. */
export function readFolderRequest(request: FolderRequest): FolderContent {
  if (!request.name?.trim()) throw new ProtocolError("The Name field is required.");
  return omitFields(request, NOT_CONTENT);
}
