import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { z } from "zod";
import {
  type AccountKeys,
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

const MIN_V2_CLIENT = [2026, 10, 1];
const MIN_V2_DESKTOP_CLIENT = [2026, 10, 2];

/** Windows, macOS, Linux and UWP, in the DeviceType enum of the clients. */
const DESKTOPS = new Set([6, 7, 8, 16]);

const isOlder = (version: number[], than: number[]) => {
  const differing = than.findIndex((part, index) => version[index] !== part);
  return differing >= 0 && Number(version[differing]) < Number(than[differing]);
};

/**
 * Refuses a client that cannot open the keys of a v2 account: it would fail only after the sign-in.
 * A client that does not tell its version is let in, unlike in Vaultwarden: our own web and CLI and
 * other tools need not send the header of the official clients.
 */
function checkClientVersion(keys: AccountKeys, deviceType: number, header: string | undefined) {
  if (keys.securityState?.securityVersion !== 2) return;
  const [, ...version] = header?.match(/^(\d+)\.(\d+)\.(\d+)/) ?? [];
  const minimum = DESKTOPS.has(deviceType) ? MIN_V2_DESKTOP_CLIENT : MIN_V2_CLIENT;
  if (version.length && isOlder(version.map(Number), minimum)) {
    throw new ProtocolError(
      "Please update your app to continue using Bitwarden",
      400,
      "invalid_client_version",
    );
  }
}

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
      // Only now, so that a stranger does not learn which accounts are v2.
      checkClientVersion(user.accountKeys, device.type, c.req.header("Bitwarden-Client-Version"));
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

    case "send_access":
      // Whoever opens a link to a Send. There are none, see disabled-features.ts, and clients know
      // from this answer to say so.
      return c.json(
        {
          kind: "expected_server",
          error: "invalid_grant",
          send_access_error_type: "send_id_invalid",
        },
        404,
      );

    default:
      throw new ProtocolError("This way to sign in is not supported");
  }
});
