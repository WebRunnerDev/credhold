import { Hono } from "hono";
import { signedIn } from "../auth/signed-in";
import { limitBody, readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import { MAX_VAULT_BODY_BYTES } from "../vault/content";
import { rotateKeys, rotateKeysAndPassword } from "./key-rotation";
import {
  passwordRotationRequest,
  readPasswordRotation,
  readRotation,
  rotationRequest,
} from "./key-rotation-request";

// The answers follow Vaultwarden 1.38.0 (src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

/** The replacement of the user key, and of everything that it encrypts. */
export const keyRotation = new Hono<{ Bindings: Env }>();

/**
 * Whom else the client has to give the new key to. There is nobody: account recovery, emergency access,
 * trusted devices and passkeys are not supported. The SDK fails if a list is missing.
 */
keyRotation.get("/key-rotation-data", signedIn, (c) =>
  c.json({
    organizationPasswordResetKeyData: [],
    emergencyAccessKeyData: [],
    trustedDeviceKeyData: [],
    passkeyKeyData: [],
    object: "keyRotationData",
  }),
);

const vaultBody = limitBody(MAX_VAULT_BODY_BYTES, 400);

keyRotation.post("/rotate-user-keys", signedIn, vaultBody, async (c) => {
  await rotateKeys(c.env, c.var.session, readRotation(await readBody(c, rotationRequest)));
  return c.body(null, 200);
});

keyRotation.post("/rotate-user-account-keys", signedIn, vaultBody, async (c) => {
  const rotation = readPasswordRotation(await readBody(c, passwordRotationRequest));
  await rotateKeysAndPassword(c.env, c.var.session, clientAddress(c), rotation);
  return c.body(null, 200);
});
