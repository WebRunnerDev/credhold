import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/worker";
import { send } from "./send";

const readHealth = async () => {
  const response = await send("/credhold/v1/health");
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
  expect(await readHealth()).toMatchObject({ lastNightlyRunAt: null });

  await runNightly("2027-01-10T03:00:00.000Z");
  expect(await readHealth()).toMatchObject({ lastNightlyRunAt: "2027-01-10T03:00:00.000Z" });

  await runNightly("2027-01-11T03:00:00.000Z");
  expect(await readHealth()).toMatchObject({ lastNightlyRunAt: "2027-01-11T03:00:00.000Z" });
});

it("reports which Worker version answered", async () => {
  expect(env.VERSION.id).toBeTruthy();
  expect(await readHealth()).toMatchObject({ versionId: env.VERSION.id });
});
