import { type Context, Hono } from "hono";
import { z } from "zod";
import type { StoredFolder } from "./db/schema";
import { ID_PATH, limitBody, ProtocolError, readBody } from "./protocol";
import { signedIn } from "./sessions";
import {
  createFolder,
  deleteFolders,
  editFolder,
  type FolderContent,
  listFolders,
  MAX_IDS_BODY_BYTES,
  readFolder,
} from "./vault";

// The answers follow Vaultwarden 1.38.0 (src/api/core/folders.rs, src/db/models/folder.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const folderRequest = z.looseObject({ name: z.string().nullish() });

/** Fields that are the server's to say, in lowercase. */
const NOT_CONTENT = new Set(["id", "object", "revisiondate"]);

async function readContent(c: Context): Promise<FolderContent> {
  const request = await readBody(c, folderRequest);
  if (!request.name?.trim()) throw new ProtocolError("The Name field is required.");
  return Object.fromEntries(
    Object.entries(request).filter(([name]) => !NOT_CONTENT.has(name.toLowerCase())),
  );
}

export const folderAnswer = ({ id, content, revisedAt }: StoredFolder) => ({
  ...content,
  id,
  revisionDate: revisedAt.toISOString(),
  object: "folder",
});

/** Twice what can be stored, as for records. */
const folderBody = limitBody(4_000_000, 400);

export const foldersApi = new Hono<{ Bindings: Env }>();

foldersApi.get("/", signedIn, async (c) => {
  const own = await listFolders(c.env.DB, c.var.session.user);
  return c.json({ data: own.map(folderAnswer), object: "list", continuationToken: null });
});

foldersApi.post("/", signedIn, folderBody, async (c) => {
  const content = await readContent(c);
  return c.json(folderAnswer(await createFolder(c.env.DB, c.var.session.user, content)));
});

foldersApi.get(ID_PATH, signedIn, async (c) =>
  c.json(folderAnswer(await readFolder(c.env.DB, c.var.session.user, c.req.param("id")))),
);

foldersApi.put(ID_PATH, signedIn, folderBody, async (c) => {
  const content = await readContent(c);
  const { user } = c.var.session;
  return c.json(folderAnswer(await editFolder(c.env.DB, user, c.req.param("id"), content)));
});

foldersApi.delete(ID_PATH, signedIn, async (c) => {
  await deleteFolders(c.env.DB, c.var.session.user, [c.req.param("id")]);
  return c.body(null, 200);
});

const deletionRequest = z.object({ ids: z.array(z.string()) });

/** Not in Vaultwarden: the web and the desktop app delete several folders at once by it. */
foldersApi.delete("/", signedIn, limitBody(MAX_IDS_BODY_BYTES, 400), async (c) => {
  const { ids } = await readBody(c, deletionRequest);
  await deleteFolders(c.env.DB, c.var.session.user, ids);
  return c.body(null, 200);
});
