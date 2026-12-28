import type { StoredFolder } from "../db/schema";

// The answer follows Vaultwarden 1.38.0 (src/db/models/folder.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

export const folderAnswer = ({ id, content, revisedAt }: StoredFolder) => ({
  ...content,
  id,
  revisionDate: revisedAt.toISOString(),
  object: "folder",
});
