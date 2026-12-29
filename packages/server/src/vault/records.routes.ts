import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { signedIn } from "../auth/signed-in";
import type { User } from "../db/schema";
import { limitBody, readBody } from "../http/body";
import { ProtocolError } from "../http/protocol-error";
import { MAX_CONTENT_BODY_BYTES, MAX_IMPORT_BODY_BYTES } from "./content";
import { ID_PATH, MAX_IDS_BODY_BYTES } from "./ids";
import { importVault } from "./import";
import { importRequest, readImportRequest } from "./import-request";
import { recordAnswer } from "./record-answer";
import { folderId, readRecordRequest, recordRequest } from "./record-request";
import {
  createRecord,
  editRecord,
  listRecords,
  moveRecords,
  preferRecord,
  readRecord,
} from "./records";

const readRequest = async (c: Context, user: User) =>
  readRecordRequest(await readBody(c, recordRequest), user);

const recordBody = limitBody(MAX_CONTENT_BODY_BYTES, 400);

const LIST_NAMES: Record<string, string> = { ciphers: "Ciphers", folders: "Folders" };

/** The name of the item as the clients read it, such as "Ciphers[3]". */
function itemName([list, index]: readonly PropertyKey[]): string | undefined {
  const name = LIST_NAMES[String(list)];
  return name && typeof index === "number" ? `${name}[${index}]` : undefined;
}

/**
 * Has the errors of an import name the record or the folder they are about. The web and the CLI look
 * it up in what they import and show its name with the message (`handleServerError` in
 * libs/importer/src/services/import.service.ts of bitwarden/clients). They crash on the "" that our
 * other errors have for a key, so an error about no item in particular has no keys at all.
 */
const nameFaultyItem: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.error) return;
  const body = await c.res.json<{ message: string }>();
  const item = c.error instanceof ProtocolError ? itemName(c.error.path) : undefined;
  c.res = Response.json(
    { ...body, validationErrors: item ? { [item]: [body.message] } : null },
    { status: c.res.status },
  );
};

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

recordsApi.post(
  "/import",
  signedIn,
  nameFaultyItem,
  limitBody(MAX_IMPORT_BODY_BYTES, 400),
  async (c) => {
    const { user } = c.var.session;
    await importVault(c.env.DB, user, readImportRequest(await readBody(c, importRequest), user));
    return c.body(null, 200);
  },
);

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
  const preferences = await readBody(c, partialRequest);
  return c.json(recordAnswer(await preferRecord(c.env.DB, user, c.req.param("id"), preferences)));
});

const moveRequest = z.object({ ids: z.array(z.string()), folderId });

recordsApi.put("/move", signedIn, limitBody(MAX_IDS_BODY_BYTES, 400), async (c) => {
  const { ids, folderId } = await readBody(c, moveRequest);
  await moveRecords(c.env.DB, c.var.session.user, ids, folderId);
  return c.body(null, 200);
});
