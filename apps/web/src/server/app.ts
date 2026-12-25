import type { Health } from "@credhold/api";
import { Hono } from "hono";
import { officialClientCors } from "./cors";
import { lastNightlyRun } from "./nightly";
import { PROTOCOL_PREFIXES } from "./prefixes";
import { answerError } from "./protocol";
import { registration } from "./registration";
import { recordUnknownPath } from "./unknown-paths";

export const app = new Hono<{ Bindings: Env }>();

for (const prefix of PROTOCOL_PREFIXES) {
  app.use(`${prefix}/*`, officialClientCors);
}

app.get("/api/alive", (c) => c.json(new Date().toISOString()));

app.get("/credhold/v1/health", async (c) => {
  const lastRun = await lastNightlyRun(c.env.DB);
  return c.json({
    versionId: c.env.VERSION.id,
    lastNightlyRunAt: lastRun?.toISOString() ?? null,
  } satisfies Health);
});

app.route("/identity/accounts/register", registration);

app.onError(answerError);

app.notFound((c) => {
  c.executionCtx.waitUntil(recordUnknownPath(c.env.DB, c.req.raw));
  return c.json({ message: "Not found" }, 404);
});
