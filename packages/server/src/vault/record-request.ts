import { z } from "zod";
import type { User } from "../db/schema";
import { looseObject, omitFields } from "../http/field-names";
import { ProtocolError } from "../http/protocol-error";
import type { NewRecord } from "./records";
import type { RotatedRecord } from "./rotation";

// The checks follow Vaultwarden 1.38.0 (src/api/core/ciphers.rs, src/db/models/cipher.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0. The protocol calls a record a
// cipher.

/**
 * The field with the content of each type, by the CipherType enum of the official clients. A copy of
 * SECTIONS in packages/crypto/src/record-shape.ts, which the server must not import.
 */
export const SECTIONS = {
  1: "login",
  2: "secureNote",
  3: "card",
  4: "identity",
  5: "sshKey",
  6: "bankAccount",
  7: "driversLicense",
  8: "passport",
} as const;

type RecordType = keyof typeof SECTIONS;

/**
 * Fields that are not a part of the record, in lowercase. Some are the server's to say, some are of
 * the user rather than of the record (ADR 0011), and some are only about the request.
 */
const NOT_CONTENT = new Set([
  "id",
  "type",
  "object",
  "creationdate",
  "revisiondate",
  "deleteddate",
  "organizationid",
  "organizationusetotp",
  "collectionids",
  "edit",
  "viewpassword",
  "permissions",
  "attachments",
  "attachments2",
  "folderid",
  "favorite",
  "archiveddate",
  "encryptedfor",
  "encryptedbykeyid",
  "lastknownrevisiondate",
]);

const object = looseObject({});
const objects = z.array(object).nullish();

/** The type check fails when a type has no schema here: its names would be kept as they were sent. */
const sectionSchemas = {
  login: looseObject({ uris: objects, fido2Credentials: objects }).nullish(),
  secureNote: object.nullish(),
  card: object.nullish(),
  identity: object.nullish(),
  sshKey: object.nullish(),
  bankAccount: object.nullish(),
  driversLicense: object.nullish(),
  passport: object.nullish(),
} satisfies Record<(typeof SECTIONS)[RecordType], z.ZodType>;

/** The iPhone app leaves it out for a record in no folder. Vaultwarden takes "" for that as well. */
export const folderId = z
  .string()
  .nullish()
  .transform((id) => id || null);

// Only what is needed to read the names in either case and to refuse what cannot be kept.
export const recordRequest = z.looseObject({
  type: z.int().refine((type): type is RecordType => type in SECTIONS, "Invalid type"),
  name: z.string().nullish(),
  data: z.string().nullish(),
  reprompt: z.literal([0, 1]).nullish(),
  ...sectionSchemas,
  fields: objects,
  passwordHistory: objects,
  folderId,
  favorite: z.boolean().nullish(),
  organizationId: z.string().nullish(),
  /** The name in the iOS app. */
  organizationID: z.string().nullish(),
  encryptedFor: z.string().nullish(),
  encryptedByKeyId: z.string().nullish(),
  lastKnownRevisionDate: z.string().nullish(),
  archivedDate: z.string().nullish(),
});

type RecordRequest = z.infer<typeof recordRequest>;

/** Whether the content is one sealed string, name included, as v2 accounts write it. */
function isSealed(data: string | null | undefined): boolean {
  try {
    const sealed: unknown = JSON.parse(data ?? "null");
    return typeof sealed === "object" && sealed !== null && "format_version" in sealed;
  } catch {
    return false;
  }
}

/** A date that cannot be read is as good as none. */
function readDate(text: string | null | undefined): Date | undefined {
  const date = new Date(text ?? "");
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** What is wrong with the request, if anything. */
function findFault(
  request: RecordRequest,
  userKeyId: string | null | undefined,
): string | undefined {
  // Otherwise no client could open the record.
  if (request.encryptedByKeyId && userKeyId && request.encryptedByKeyId !== userKeyId) {
    return "Cipher was not encrypted with the current user key. Please try again.";
  }
  if (!isSealed(request.data)) {
    if (!request.name?.trim()) return "The Name field is required.";
    if (!request[SECTIONS[request.type]]) return "Data missing";
  }
  // There are no organizations yet, so nobody has any.
  if (request.organizationId || request.organizationID) {
    return "You don't have permission to add item to organization";
  }
}

/** What of the request is about the record itself. Refuses one that cannot be kept or opened again. */
function readContent(request: RecordRequest, userKeyId: string | null | undefined) {
  const fault = findFault(request, userKeyId);
  if (fault) throw new ProtocolError(fault);
  return {
    type: request.type,
    content: omitFields(request, NOT_CONTENT),
    lastKnownRevisionDate: readDate(request.lastKnownRevisionDate),
  };
}

/** The record that the request asks to save. */
export function readRecordRequest(
  request: RecordRequest,
  user: User,
): NewRecord & { lastKnownRevisionDate?: Date } {
  if (request.encryptedFor && request.encryptedFor !== user.id) {
    throw new ProtocolError("Cipher was not encrypted for the current user. Please try again.");
  }
  return {
    ...readContent(request, user.masterPasswordUnlock.containedKeyId),
    folderId: request.folderId,
    favorite: request.favorite ?? undefined,
    // Unlike in Vaultwarden, a client that leaves it out does not take the record out of the archive:
    // the SDK does so for any record that it does not know to be archived, even with an old copy.
    archivedAt: request.archivedDate === null ? null : readDate(request.archivedDate),
  };
}

export const rotatedRecordRequest = recordRequest.extend({ id: z.guid() });

/**
 * The record that a rotation of the keys has encrypted anew. What the user has set for themselves on
 * it does not change with the keys. `encryptedFor` says nothing here: the SDK sends zeros.
 */
export const readRotatedRecord = (
  { id, ...request }: z.infer<typeof rotatedRecordRequest>,
  newUserKeyId: string | null | undefined,
): RotatedRecord => ({ id, ...readContent(request, newUserKeyId) });
