import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { type Device, devices, users } from "../db/schema";
import { ProtocolError } from "../http/protocol-error";
import { signedIn } from "./sessions";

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
  const known = await drizzle(c.env.DB)
    .select({ identifier: devices.identifier })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(users.email, email), eq(devices.identifier, identifier)))
    .get();
  return c.json(known !== undefined);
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
  const own = await drizzle(c.env.DB)
    .select()
    .from(devices)
    .where(eq(devices.userId, c.var.session.user.id));
  return c.json({ data: own.map(deviceAnswer), continuationToken: null, object: "list" });
});
