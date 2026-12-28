import type { Health } from "@credhold/api";
import { Hono } from "hono";
import { lastNightlyRun } from "./nightly";

export const health = new Hono<{ Bindings: Env }>();

health.get("/health", async (c) => {
  const lastRun = await lastNightlyRun(c.env.DB);
  return c.json({
    versionId: c.env.VERSION.id,
    lastNightlyRunAt: lastRun?.toISOString() ?? null,
  } satisfies Health);
});
