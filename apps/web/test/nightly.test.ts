import { createScheduledController } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/worker";

const readHealth = async () => {
  const response = await exports.default.fetch(
    new Request("https://vault.example.com/credhold/v1/health"),
  );
  expect(response.status).toBe(200);
  return response.json();
};

const runNightly = async (scheduledTime: string) => {
  await worker.scheduled(
    createScheduledController({ cron: "0 3 * * *", scheduledTime: new Date(scheduledTime) }),
    env,
  );
};

it("records each nightly run in D1 and reports the latest one over HTTP", async () => {
  expect(await readHealth()).toEqual({ lastNightlyRunAt: null });

  await runNightly("2027-01-10T03:00:00.000Z");
  expect(await readHealth()).toEqual({ lastNightlyRunAt: "2027-01-10T03:00:00.000Z" });

  await runNightly("2027-01-11T03:00:00.000Z");
  expect(await readHealth()).toEqual({ lastNightlyRunAt: "2027-01-11T03:00:00.000Z" });
});
