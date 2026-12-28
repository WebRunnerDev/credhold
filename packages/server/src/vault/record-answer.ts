import { SECTIONS } from "./record-request";
import type { VaultRecord } from "./records";

// The answers follow Vaultwarden 1.38.0 (src/api/core/ciphers.rs, src/db/models/cipher.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0. The protocol calls a record a
// cipher.

export const recordAnswer = ({
  id,
  type,
  content,
  createdAt,
  revisedAt,
  folderId,
  favorite,
}: VaultRecord) => ({
  // Clients expect these to be there, whether or not they were sent.
  name: null,
  notes: null,
  key: null,
  fields: null,
  passwordHistory: null,
  ...Object.fromEntries(Object.values(SECTIONS).map((section) => [section, null])),
  ...content,
  reprompt: content.reprompt ?? 0,
  id,
  type,
  creationDate: createdAt.toISOString(),
  revisionDate: revisedAt.toISOString(),
  // There is nothing to store these in yet.
  deletedDate: null,
  archivedDate: null,
  folderId,
  favorite,
  // Organizations and attachments are not supported.
  organizationId: null,
  collectionIds: [],
  attachments: null,
  organizationUseTotp: true,
  // The owner may do anything with the record.
  edit: true,
  viewPassword: true,
  permissions: { delete: true, restore: true },
  object: "cipherDetails",
});
