import { type Context, Hono } from "hono";
import { readConfirmation } from "../auth/confirmation";
import { signedIn } from "../auth/signed-in";
import { limitBody, readBody } from "../http/body";
import { ID_PATH, idsRequest, MAX_IDS_BODY_BYTES, notFound } from "./ids";
import { purgeVault } from "./purge";
import { recordAnswer, recordListAnswer } from "./record-answer";
import {
  archiveRecord,
  archiveRecords,
  deleteRecord,
  deleteRecords,
  restoreRecord,
  restoreRecords,
  trashRecord,
  trashRecords,
  unarchiveRecord,
  unarchiveRecords,
} from "./record-states";

// The answers follow Vaultwarden 1.38.0 (src/api/core/ciphers.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const idsBody = limitBody(MAX_IDS_BODY_BYTES, 400);

const readIds = async (c: Context) => (await readBody(c, idsRequest)).ids;

/** The trash, the archive and deletion. What is in a record is in records.routes.ts. */
export const recordStatesApi = new Hono<{ Bindings: Env }>();

/** Into the trash: only the method DELETE is for good. */
recordStatesApi.put(`${ID_PATH}/delete`, signedIn, async (c) => {
  await trashRecord(c.env.DB, c.var.session.user, c.req.param("id"));
  return c.body(null, 200);
});

recordStatesApi.put("/delete", signedIn, idsBody, async (c) => {
  await trashRecords(c.env.DB, c.var.session.user, await readIds(c));
  return c.body(null, 200);
});

recordStatesApi.put(`${ID_PATH}/restore`, signedIn, async (c) =>
  c.json(recordAnswer(await restoreRecord(c.env.DB, c.var.session.user, c.req.param("id")))),
);

recordStatesApi.put("/restore", signedIn, idsBody, async (c) =>
  c.json(recordListAnswer(await restoreRecords(c.env.DB, c.var.session.user, await readIds(c)))),
);

recordStatesApi.put(`${ID_PATH}/archive`, signedIn, async (c) =>
  c.json(recordAnswer(await archiveRecord(c.env.DB, c.var.session.user, c.req.param("id")))),
);

recordStatesApi.put("/archive", signedIn, idsBody, async (c) =>
  c.json(recordListAnswer(await archiveRecords(c.env.DB, c.var.session.user, await readIds(c)))),
);

recordStatesApi.put(`${ID_PATH}/unarchive`, signedIn, async (c) =>
  c.json(recordAnswer(await unarchiveRecord(c.env.DB, c.var.session.user, c.req.param("id")))),
);

recordStatesApi.put("/unarchive", signedIn, idsBody, async (c) =>
  c.json(recordListAnswer(await unarchiveRecords(c.env.DB, c.var.session.user, await readIds(c)))),
);

recordStatesApi.delete(ID_PATH, signedIn, async (c) => {
  await deleteRecord(c.env.DB, c.var.session.user, c.req.param("id"));
  return c.body(null, 200);
});

recordStatesApi.delete("/", signedIn, idsBody, async (c) => {
  await deleteRecords(c.env.DB, c.var.session.user, await readIds(c));
  return c.body(null, 200);
});

/** Empties the vault of the user, for good. */
recordStatesApi.post("/purge", signedIn, limitBody(16 * 1024), async (c) => {
  // The vault of an organization is meant, not that of the user, and there are no organizations.
  if (c.req.query("organizationId") !== undefined) throw notFound();
  await purgeVault(c.env, c.var.session.user, await readConfirmation(c));
  return c.body(null, 200);
});
