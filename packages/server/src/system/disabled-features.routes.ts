import { Hono } from "hono";
import { signedIn } from "../auth/signed-in";
import { ProtocolError } from "../http/protocol-error";

// Clients have no switch for a feature that the server lacks: they call it and show what they get.
// So these paths answer as Vaultwarden 1.38.0 does with the feature turned off
// (src/api/notifications.rs, src/api/icons.rs, src/api/core/sends.rs, src/api/core/ciphers.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0. Having a route also keeps
// them out of the unknown path log. Where attachments differ is noted below.

export const disabledFeatures = new Hono<{ Bindings: Env }>();

// ENABLE_WEBSOCKET=false. Clients try again every few minutes and sync by the clock meanwhile.
disabledFeatures.on("GET", ["/notifications/hub", "/notifications/anonymous-hub"], (c) =>
  c.json({ message: "Not found" }, 404),
);

// DISABLE_ICON_DOWNLOAD=true. Without the cache header clients would ask for every site each time.
disabledFeatures.get("/icons/:host/icon.png", (c) =>
  c.body(null, 404, { "Cache-Control": "public, immutable, max-age=259200" }),
);

// SENDS_ALLOWED=false, for a user who has none.
disabledFeatures.get("/api/sends", signedIn, (c) =>
  c.json({ data: [], object: "list", continuationToken: null }),
);

disabledFeatures.on("POST", ["/api/sends", "/api/sends/file/v2"], signedIn, () => {
  throw new ProtocolError(
    "Due to an Enterprise Policy, you are only able to delete an existing Send.",
  );
});

const noSuchSend = () => {
  throw new ProtocolError("Resource not found.", 404);
};
disabledFeatures.on(["GET", "PUT", "DELETE"], "/api/sends/:id", signedIn, noSuchSend);
disabledFeatures.put("/api/sends/:id/remove-password", signedIn, noSuchSend);
disabledFeatures.post("/api/sends/:id/file/:fileId", signedIn, noSuchSend);

// USER_ATTACHMENT_LIMIT=0, for a user who has none. Not exact where Vaultwarden looks for the
// record first, to add an attachment or to read one: there it answers "Cipher doesn't exist" when
// there is none, and 404 to GET .../admin on a personal record. Here the answer is always about the
// attachment.
const ATTACHMENTS = "/api/ciphers/:id/attachment";

disabledFeatures.on(
  "POST",
  [ATTACHMENTS, `${ATTACHMENTS}-admin`, `${ATTACHMENTS}/v2`],
  signedIn,
  () => {
    throw new ProtocolError("Attachments are disabled");
  },
);

const noSuchAttachment = () => {
  throw new ProtocolError("Attachment doesn't exist");
};
disabledFeatures.on(
  ["GET", "POST", "DELETE"],
  `${ATTACHMENTS}/:attachmentId`,
  signedIn,
  noSuchAttachment,
);
disabledFeatures.on(
  ["GET", "DELETE"],
  `${ATTACHMENTS}/:attachmentId/admin`,
  signedIn,
  noSuchAttachment,
);
disabledFeatures.post(
  `${ATTACHMENTS}/:attachmentId/:action{share|delete|delete-admin}`,
  signedIn,
  noSuchAttachment,
);
