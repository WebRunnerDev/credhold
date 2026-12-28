import type { Health } from "@credhold/api";
import { Hono } from "hono";
import { accounts } from "./accounts";
import { officialClientCors } from "./cors";
import { devicesApi } from "./devices";
import { disabledFeatures } from "./disabled-features";
import { foldersApi } from "./folders";
import { identity } from "./identity";
import { lastNightlyRun } from "./nightly";
import { PROTOCOL_PREFIXES } from "./prefixes";
import { answerError } from "./protocol";
import { recordsApi } from "./records";
import { registration } from "./registration";
import { service } from "./service";
import { sync } from "./sync";
import { twoFactor } from "./two-factor";
import { recordUnknownPath } from "./unknown-paths";

export const app = new Hono<{ Bindings: Env }>();

for (const prefix of PROTOCOL_PREFIXES) {
  app.use(`${prefix}/*`, officialClientCors);
}

app.get("/credhold/v1/health", async (c) => {
  const lastRun = await lastNightlyRun(c.env.DB);
  return c.json({
    versionId: c.env.VERSION.id,
    lastNightlyRunAt: lastRun?.toISOString() ?? null,
  } satisfies Health);
});

app.route("/identity/accounts/register", registration);
app.route("/identity", identity);
app.route("/api", service);
app.route("/api", sync);
app.route("/api/devices", devicesApi);
app.route("/api/accounts", accounts);
app.route("/api/two-factor", twoFactor);
app.route("/api/ciphers", recordsApi);
app.route("/api/folders", foldersApi);
app.route("/", disabledFeatures);

app.onError(answerError);

app.notFound((c) => {
  c.executionCtx.waitUntil(recordUnknownPath(c.env.DB, c.req.raw));
  return c.json({ message: "Not found" }, 404);
});
