import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { z } from "zod";
import {
  accountKeysAnswer,
  email,
  type Kdf,
  kdfAnswer,
  userDecryptionAnswer,
} from "./account-data";
import { users } from "./db/schema";
import { limitBody, ProtocolError, readBody } from "./protocol";
import { serverKey } from "./server-keys";
import { checkPassword, openSession, refreshSession } from "./sessions";

// The answers follow Vaultwarden 1.38.0 (src/api/identity.rs, src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const smallBody = limitBody(16 * 1024);

/** What a client asks before and at sign-in. Registration is in registration.ts. */
export const identity = new Hono<{ Bindings: Env }>();

/** What new accounts have: from the official clients, and from ours. */
const COMMON_KDFS: readonly Kdf[] = [
  { kdfType: 0, iterations: 600_000 },
  { kdfType: 1, iterations: 6, memory: 32, parallelism: 4 },
];

/**
 * Always the same for one email, so that asking twice does not tell it from a registered one. Keyed,
 * so that nobody can compute it and compare.
 */
async function unknownEmailKdf(env: Env, address: string): Promise<Kdf> {
  const key = await serverKey(env, "kdf of an unknown email");
  const tag = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(address));
  return COMMON_KDFS[new DataView(tag).getUint32(0) % COMMON_KDFS.length] as Kdf;
}

identity.on("POST", ["/accounts/prelogin", "/accounts/prelogin/password"], smallBody, async (c) => {
  const request = await readBody(c, z.object({ email }));
  // Made for a registered email too, so that both take the same time and need the same secret.
  const unknown = await unknownEmailKdf(c.env, request.email);
  const user = await drizzle(c.env.DB)
    .select({ unlock: users.masterPasswordUnlock })
    .from(users)
    .where(eq(users.email, request.email))
    .get();
  const kdf = kdfAnswer(user?.unlock.kdf ?? unknown);
  return c.json({
    kdf: kdf.kdfType,
    kdfIterations: kdf.iterations,
    kdfMemory: kdf.memory,
    kdfParallelism: kdf.parallelism,
    kdfSettings: kdf,
    // Always the email today. Clients take null for that, as every server they know answers.
    salt: null,
  });
});

/** Clients write the names of the form as grant_type, deviceName or DeviceName. */
async function readForm(c: Context) {
  const fields = new Map(
    [...new URLSearchParams(await c.req.text())].map(([name, value]) => [
      name.toLowerCase().replaceAll("_", ""),
      value,
    ]),
  );
  const optional = (name: string) => fields.get(name.replaceAll("_", ""))?.trim() || undefined;
  const required = (name: string) => {
    const value = optional(name);
    if (!value) throw new ProtocolError(`${name} cannot be blank`);
    return value;
  };
  return { optional, required };
}

const UNKNOWN_BROWSER = 14;

/** The iOS app has sent its name here instead of the number. */
const readDeviceType = (type: string) =>
  /^\d{1,3}$/.test(type) ? Number(type) : type.toLowerCase() === "ios" ? 1 : UNKNOWN_BROWSER;

identity.post("/connect/token", smallBody, async (c) => {
  const { optional, required } = await readForm(c);
  const { origin } = new URL(c.req.url);

  switch (required("grant_type")) {
    case "refresh_token": {
      // Only repeated in the new session token, so not worth a refusal.
      const client = { clientId: optional("client_id") ?? "undefined", origin };
      return c.json(await refreshSession(c.env, required("refresh_token"), client));
    }

    case "password": {
      const client = { clientId: required("client_id"), origin };
      const device = {
        identifier: required("device_identifier"),
        name: required("device_name"),
        type: readDeviceType(required("device_type")),
      };
      const address = required("username").toLowerCase();
      const user = await checkPassword(c.env.DB, address, required("password"));
      const unlock = user.masterPasswordUnlock;
      const kdf = kdfAnswer(unlock.kdf);
      return c.json({
        ...(await openSession(c.env, user, device, client)),
        Key: unlock.masterKeyWrappedUserKey,
        PrivateKey: user.accountKeys.publicKeyEncryptionKeyPair.wrappedPrivateKey,
        Kdf: kdf.kdfType,
        KdfIterations: kdf.iterations,
        KdfMemory: kdf.memory,
        KdfParallelism: kdf.parallelism,
        ForcePasswordReset: false,
        MasterPasswordPolicy: { Object: "masterPasswordPolicy" },
        AccountKeys: accountKeysAnswer(user.accountKeys),
        UserDecryptionOptions: userDecryptionAnswer(unlock),
      });
    }

    default:
      throw new ProtocolError("This way to sign in is not supported");
  }
});
