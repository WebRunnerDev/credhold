import { Hono } from "hono";
import { z } from "zod";
import { limitBody, readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import { readAuthenticator, readRecoveryCode, turnTotpOff, turnTotpOn } from "./authenticator";
import { signedIn } from "./signed-in";
import { SECRET_FORMAT } from "./totp";

// The answers follow Vaultwarden 1.38.0 (src/api/core/two_factor),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0. Of the ways of two-step
// login that clients know there is only the authenticator. The paths of the others, such as
// /get-email and /get-webauthn, do not exist.

const smallBody = limitBody(16 * 1024);

/** Its number in the TwoFactorProviderType enum of the clients. */
const AUTHENTICATOR = 0;

export const twoFactor = new Hono<{ Bindings: Env }>();

twoFactor.get("/", signedIn, (c) => {
  const isOn = c.var.session.user.totpSecret !== null;
  return c.json({
    data: isOn ? [{ enabled: true, type: AUTHENTICATOR, object: "twoFactorProvider" }] : [],
    object: "list",
    continuationToken: null,
  });
});

const passwordRequest = z.object({ masterPasswordHash: z.string() });

twoFactor.post("/get-authenticator", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, passwordRequest);
  const { isOn, secret, verificationToken } = await readAuthenticator(c.env, c.var.session.user, {
    clientHash: masterPasswordHash,
    address: clientAddress(c),
  });
  return c.json({
    authenticator: { enabled: isOn, key: secret },
    userVerificationToken: verificationToken,
    object: "twoFactorAuthenticator",
  });
});

const disableRequest = z.object({
  key: z.string().regex(SECRET_FORMAT),
  userVerificationToken: z.string(),
});
const enableRequest = disableRequest.extend({ token: z.string() });

twoFactor.put("/authenticator", signedIn, smallBody, async (c) => {
  const { key, token, userVerificationToken } = await readBody(c, enableRequest);
  await turnTotpOn(c.env, c.var.session.user, {
    secret: key,
    verificationToken: userVerificationToken,
    code: token.trim(),
  });
  return c.json({ authenticator: { enabled: true, key }, object: "twoFactorAuthenticatorUpdate" });
});

twoFactor.delete("/authenticator", signedIn, smallBody, async (c) => {
  const { key, userVerificationToken } = await readBody(c, disableRequest);
  await turnTotpOff(c.env, c.var.session.user, {
    secret: key,
    verificationToken: userVerificationToken,
  });
  return c.body(null, 200);
});

/** The answer is null until TOTP is first turned on: clients then say that there is none yet. */
twoFactor.post("/get-recover", signedIn, smallBody, async (c) => {
  const { masterPasswordHash } = await readBody(c, passwordRequest);
  const code = await readRecoveryCode(c.env, c.var.session.user, {
    clientHash: masterPasswordHash,
    address: clientAddress(c),
  });
  return c.json({ code, object: "twoFactorRecover" });
});
