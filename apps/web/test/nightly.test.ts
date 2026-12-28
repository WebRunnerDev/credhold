import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/worker";
import { send } from "./send";

const countAttempts = () => env.DB.prepare("SELECT count(*) AS n FROM attempts").first("n");

const runNightly = (scheduledTime: number) =>
  worker.scheduled(createScheduledController({ cron: "0 3 * * *", scheduledTime }), env);

it("deletes the counted attempts that no longer mean anything, and no others", async () => {
  await send("/identity/accounts/register/send-verification-email", {
    method: "POST",
    body: JSON.stringify({ email: "alice@example.com" }),
  });
  expect(await countAttempts()).toBe(1);

  await runNightly(Date.now());
  expect(await countAttempts()).toBe(1);

  await runNightly(Date.now() + 60_000);
  expect(await countAttempts()).toBe(0);
});
