import { Hono } from "hono";
import type { Device } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { isKnownDevice, listDevices } from "./devices";
import { revokeSession } from "./sessions";
import { signedIn } from "./signed-in";

// The answers follow Vaultwarden 1.38.0 (src/api/core/accounts.rs, src/db/models/device.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

export const devicesApi = new Hono<{ Bindings: Env }>();

/** Asked before sign-in, so it has no session. */
devicesApi.get("/knowndevice", async (c) => {
  const encodedEmail = c.req.header("X-Request-Email");
  const identifier = c.req.header("X-Device-Identifier");
  if (!encodedEmail || !identifier) {
    throw new ProtocolError("X-Request-Email and X-Device-Identifier are required");
  }
  const email = Buffer.from(encodedEmail, "base64url").toString().trim().toLowerCase();
  return c.json(await isKnownDevice(c.env.DB, email, identifier));
});

const deviceAnswer = (device: Device) => ({
  id: device.identifier,
  identifier: device.identifier,
  name: device.name,
  type: device.type,
  creationDate: device.createdAt.toISOString(),
  lastActivityDate: device.lastActiveAt.toISOString(),
  // Signing in with the approval of another device is not supported.
  isTrusted: false,
  encryptedUserKey: null,
  encryptedPublicKey: null,
  devicePendingAuthRequest: null,
  object: "device",
});

devicesApi.get("/", signedIn, async (c) => {
  const own = await listDevices(c.env.DB, c.var.session.user);
  return c.json({ data: own.map(deviceAnswer), continuationToken: null, object: "list" });
});

// Vaultwarden does not have it. As in the official server (src/Api/Controllers/DevicesController.cs).
// Our web ends its session by this when the user signs out.
devicesApi.delete("/:id", signedIn, async (c) => {
  const { user, device: own } = c.var.session;
  const identifier = c.req.param("id");
  if (identifier === own.identifier) {
    // If it is not there any more, it has ended already.
    await revokeSession(c.env.DB, own);
  } else if (!(await revokeSession(c.env.DB, { userId: user.id, identifier }))) {
    throw new ProtocolError("Resource not found.", 404);
  }
  return c.body(null, 200);
});
