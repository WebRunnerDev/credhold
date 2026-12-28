import { type Context, Hono } from "hono";
import { z } from "zod";
import type { User } from "./db/schema";
import { ID_PATH, limitBody, looseObject, ProtocolError, readBody } from "./protocol";
import { signedIn } from "./sessions";
import {
  createRecord,
  editRecord,
  listRecords,
  MAX_IDS_BODY_BYTES,
  type NewRecord,
  preferRecords,
  readRecord,
  type VaultRecord,
} from "./vault";

// The answers and the checks follow Vaultwarden 1.38.0 (src/api/core/ciphers.rs,
// src/db/models/cipher.rs), https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.
// The protocol calls a record a cipher.

/**
 * The field with the content of each type, by the CipherType enum of the official clients. A copy of
 * SECTIONS in packages/crypto/src/record-shape.ts, which the server must not import.
 */
const SECTIONS = {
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
const folderId = z
  .string()
  .nullish()
  .transform((id) => id || null);

// Only what is needed to read the names in either case and to refuse what cannot be kept.
const recordRequest = z.looseObject({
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

/** What is wrong with the request, if anything. */
function findFault(request: RecordRequest, user: User): string | undefined {
  // Otherwise no client could open the record.
  if (request.encryptedFor && request.encryptedFor !== user.id) {
    return "Cipher was not encrypted for the current user. Please try again.";
  }
  const { containedKeyId } = user.masterPasswordUnlock;
  if (request.encryptedByKeyId && containedKeyId && request.encryptedByKeyId !== containedKeyId) {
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

async function readRequest(
  c: Context,
  user: User,
): Promise<NewRecord & { lastKnownRevisionDate?: Date }> {
  const request = await readBody(c, recordRequest);
  const fault = findFault(request, user);
  if (fault) throw new ProtocolError(fault);
  const content = Object.fromEntries(
    Object.entries(request).filter(([name]) => !NOT_CONTENT.has(name.toLowerCase())),
  );
  const known = new Date(request.lastKnownRevisionDate ?? "");
  return {
    type: request.type,
    content,
    folderId: request.folderId,
    favorite: request.favorite ?? undefined,
    // A date that cannot be read is as good as none.
    lastKnownRevisionDate: Number.isNaN(known.getTime()) ? undefined : known,
  };
}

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

/** Twice what can be stored: escapes and spaces take more room in a body than in the vault. */
const recordBody = limitBody(4_000_000, 400);

export const recordsApi = new Hono<{ Bindings: Env }>();

recordsApi.get("/", signedIn, async (c) => {
  const own = await listRecords(c.env.DB, c.var.session.user);
  return c.json({ data: own.map(recordAnswer), object: "list", continuationToken: null });
});

recordsApi.post("/", signedIn, recordBody, async (c) => {
  const { user } = c.var.session;
  const request = await readRequest(c, user);
  return c.json(recordAnswer(await createRecord(c.env.DB, user, request)));
});

/** Clients ask by the second path after a push notification or a change of attachments. */
recordsApi.on("GET", [ID_PATH, `${ID_PATH}/details`], signedIn, async (c) =>
  c.json(recordAnswer(await readRecord(c.env.DB, c.var.session.user, c.req.param("id")))),
);

/** Replaces the whole content: a field that is not sent is one that the client has removed. */
recordsApi.put(ID_PATH, signedIn, recordBody, async (c) => {
  const { user } = c.var.session;
  const { lastKnownRevisionDate, ...request } = await readRequest(c, user);
  const id = c.req.param("id");
  return c.json(recordAnswer(await editRecord(c.env.DB, user, id, request, lastKnownRevisionDate)));
});

const partialRequest = z.object({ folderId, favorite: z.boolean() });

/** Sets only what the user has for themselves, so it needs no more than the right to read. */
recordsApi.put(`${ID_PATH}/partial`, signedIn, recordBody, async (c) => {
  const { user } = c.var.session;
  const id = c.req.param("id");
  await preferRecords(c.env.DB, user, [id], await readBody(c, partialRequest));
  return c.json(recordAnswer(await readRecord(c.env.DB, user, id)));
});

const moveRequest = z.object({ ids: z.array(z.string()), folderId });

recordsApi.put("/move", signedIn, limitBody(MAX_IDS_BODY_BYTES, 400), async (c) => {
  const { ids, folderId } = await readBody(c, moveRequest);
  await preferRecords(c.env.DB, c.var.session.user, ids, { folderId });
  return c.body(null, 200);
});
