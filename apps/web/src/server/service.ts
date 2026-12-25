import { Hono } from "hono";

/**
 * The version of the Bitwarden server that clients are told they talk to, not of our deployment:
 * they turn features on and off by it. The same as in Vaultwarden 1.38.0 (src/api/core/mod.rs),
 * whose answers this file follows, https://github.com/dani-garcia/vaultwarden, licensed under
 * AGPL-3.0.
 */
const BITWARDEN_SERVER_VERSION = "2026.6.0";

/** What clients ask of the server itself, signed in or not. */
export const service = new Hono<{ Bindings: Env }>();

service.on("GET", ["/alive", "/now"], (c) => c.json(new Date().toISOString()));

service.get("/version", (c) => c.json(BITWARDEN_SERVER_VERSION));

service.get("/config", (c) => {
  const { origin } = new URL(c.req.url);
  return c.json({
    version: BITWARDEN_SERVER_VERSION,
    gitHash: null,
    server: { name: "Credhold", url: "https://github.com/WebRunnerDev/credhold" },
    settings: {
      // True would hide registration from the people on the email allowlist too.
      disableUserRegistration: false,
      suppressOnboardingInterstitials: false,
    },
    environment: {
      vault: origin,
      api: `${origin}/api`,
      identity: `${origin}/identity`,
      notifications: `${origin}/notifications`,
      sso: "",
      cloudRegion: null,
      fillAssistRules: null,
    },
    // 0 is SignalR, the only kind a server that is not Bitwarden's own offers.
    push: { pushTechnology: 0, vapidPublicKey: null },
    featureStates: {},
    communication: null,
    object: "config",
  });
});
