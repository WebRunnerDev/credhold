import { Hono } from "hono";
import { accounts } from "./accounts/accounts.routes";
import { keyRotation } from "./accounts/key-rotation.routes";
import { registration } from "./accounts/registration.routes";
import { devicesApi } from "./auth/devices.routes";
import { identity } from "./auth/sign-in.routes";
import { twoFactor } from "./auth/two-factor.routes";
import { officialClientCors } from "./http/cors";
import { answerError } from "./http/error-answer";
import { PROTOCOL_PREFIXES } from "./http/prefixes";
import { disabledFeatures } from "./system/disabled-features.routes";
import { health } from "./system/health.routes";
import { service } from "./system/service.routes";
import { recordUnknownPath } from "./system/unknown-paths";
import { foldersApi } from "./vault/folders.routes";
import { recordStatesApi } from "./vault/record-states.routes";
import { recordsApi } from "./vault/records.routes";
import { sync } from "./vault/sync.routes";

// Not strict: the iPhone app puts a slash at the end of some paths, and the official server ignores it.
export const app = new Hono<{ Bindings: Env }>({ strict: false });

for (const prefix of PROTOCOL_PREFIXES) {
  app.use(`${prefix}/*`, officialClientCors);
}

app.route("/credhold/v1", health);
app.route("/identity/accounts/register", registration);
app.route("/identity", identity);
app.route("/api", service);
app.route("/api", sync);
app.route("/api/devices", devicesApi);
app.route("/api/accounts", accounts);
app.route("/api/accounts/key-management", keyRotation);
app.route("/api/two-factor", twoFactor);
app.route("/api/ciphers", recordsApi);
app.route("/api/ciphers", recordStatesApi);
app.route("/api/folders", foldersApi);
app.route("/", disabledFeatures);

app.onError(answerError);

app.notFound((c) => {
  c.executionCtx.waitUntil(recordUnknownPath(c.env.DB, c.req.raw));
  return c.json({ message: "Not found" }, 404);
});
