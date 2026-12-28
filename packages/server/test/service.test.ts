import { expect, it } from "vitest";
import { send } from "./send";

// What Vaultwarden 1.38.0 says it is compatible with (src/api/core/mod.rs).
const VERSION = "2026.6.0";

it("tells clients its addresses and the version it is compatible with", async () => {
  const response = await send("/api/config");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    version: VERSION,
    gitHash: null,
    server: { name: "Credhold", url: "https://github.com/WebRunnerDev/credhold" },
    settings: { disableUserRegistration: false, suppressOnboardingInterstitials: false },
    environment: {
      vault: "https://vault.example.com",
      api: "https://vault.example.com/api",
      identity: "https://vault.example.com/identity",
      notifications: "https://vault.example.com/notifications",
      sso: "",
      cloudRegion: null,
      fillAssistRules: null,
    },
    push: { pushTechnology: 0, vapidPublicKey: null },
    featureStates: {},
    communication: null,
    object: "config",
  });
});

it("answers with the same version on its own", async () => {
  expect(await (await send("/api/version")).json()).toBe(VERSION);
});

it.each(["/api/alive", "/api/now"])("tells the time at %s", async (path) => {
  const before = Date.now();
  const time = await (await send(path)).json<string>();

  expect(new Date(time).toISOString()).toBe(time);
  expect(Date.parse(time)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(time)).toBeLessThanOrEqual(Date.now());
});
