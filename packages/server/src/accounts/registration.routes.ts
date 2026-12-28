import { Hono } from "hono";
import { limitBody, readBody } from "../http/body";
import {
  clickedRequest,
  finishRegistration,
  finishRequest,
  readToken,
  startRegistration,
  startRequest,
} from "./registration";

// The answers follow Vaultwarden 1.38.0 (src/api/identity.rs, src/api/core/accounts.rs),
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

/** The keys of an account take about 15 KB. Far below the 2 MB that D1 lets a row have. */
const MAX_BODY_BYTES = 256 * 1024;

/** The three steps of registration. Only the last one tells that an email is already registered. */
export const registration = new Hono<{ Bindings: Env }>();

registration.use(limitBody(MAX_BODY_BYTES));

registration.post("/send-verification-email", async (c) => {
  const token = await startRegistration(c.env, await readBody(c, startRequest));
  // The iOS app does not ask for JSON and would take the quotes as a part of the token.
  return c.req.header("Accept")?.includes("application/json") ? c.json(token) : c.text(token);
});

registration.post("/verification-email-clicked", async (c) => {
  const request = await readBody(c, clickedRequest);
  readToken(request.emailVerificationToken, request.email);
  return c.body(null, 200);
});

registration.post("/finish", async (c) => {
  await finishRegistration(c.env, await readBody(c, finishRequest));
  return c.json({ object: "registerFinish" });
});
