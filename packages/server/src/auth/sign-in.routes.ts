import { type Context, Hono } from "hono";
import { z } from "zod";
import {
  accountKeysAnswer,
  email,
  kdfAnswer,
  userDecryptionAnswer,
} from "../accounts/account-data";
import { findKdf } from "../accounts/kdf";
import type { User } from "../db/schema";
import { limitBody, readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import { ProtocolError } from "../http/protocol-error";
import { CODE_REQUIRED } from "./second-factor";
import { refreshSession } from "./sessions";
import { signIn, signInWithApiKey } from "./sign-in";

// The answers follow Vaultwarden 1.38.0 (src/api/identity.rs, src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

const smallBody = limitBody(16 * 1024);

/** What a client asks before and at sign-in. Registration is in accounts/registration.routes.ts. */
export const identity = new Hono<{ Bindings: Env }>();

identity.on("POST", ["/accounts/prelogin", "/accounts/prelogin/password"], smallBody, async (c) => {
  const request = await readBody(c, z.object({ email }));
  const kdf = kdfAnswer(await findKdf(c.env.DB, request.email));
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

const readDevice = ({ required }: Awaited<ReturnType<typeof readForm>>) => ({
  identifier: required("device_identifier"),
  name: required("device_name"),
  type: readDeviceType(required("device_type")),
});

/** The tokens, and what the client needs to unlock the vault. */
function signInAnswer(user: User, tokens: object) {
  const unlock = user.masterPasswordUnlock;
  const kdf = kdfAnswer(unlock.kdf);
  return {
    ...tokens,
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
  };
}

identity.post("/connect/token", smallBody, async (c) => {
  const form = await readForm(c);
  const { optional, required } = form;
  const { origin } = new URL(c.req.url);

  switch (required("grant_type")) {
    case "refresh_token": {
      // Only repeated in the new session token, so not worth a refusal.
      const client = { clientId: optional("client_id") ?? "undefined", origin };
      return c.json(await refreshSession(c.env, required("refresh_token"), client));
    }

    case "password": {
      const client = { clientId: required("client_id"), origin };
      const session = await signIn(c.env, {
        email: required("username").toLowerCase(),
        clientHash: required("password"),
        secondFactor: {
          provider: optional("two_factor_provider"),
          token: optional("two_factor_token"),
          remember: optional("two_factor_remember") === "1",
        },
        device: readDevice(form),
        client,
        clientVersion: c.req.header("Bitwarden-Client-Version"),
        address: clientAddress(c),
      });
      if (!session) return c.json(CODE_REQUIRED, 400);
      const { user, tokens, rememberToken } = session;
      return c.json({
        ...signInAnswer(user, tokens),
        ...(rememberToken ? { TwoFactorToken: rememberToken } : {}),
      });
    }

    case "client_credentials": {
      const client = { clientId: required("client_id"), origin };
      const { user, tokens } = await signInWithApiKey(c.env, {
        apiKey: required("client_secret"),
        device: readDevice(form),
        client,
        clientVersion: c.req.header("Bitwarden-Client-Version"),
      });
      return c.json(signInAnswer(user, tokens));
    }

    case "send_access":
      // Whoever opens a link to a Send. There are none, see system/disabled-features.routes.ts, and
      // clients know from this answer to say so.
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
