import { exports } from "cloudflare:workers";

/** Sends a request to the Worker's HTTP entry, the way a client reaches a deployed server. */
export const send = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`https://vault.example.com${path}`, init));
