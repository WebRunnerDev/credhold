import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const send = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`https://vault.example.com${path}`, init));

const preflight = (path: string, origin: string, method: string, requestHeaders: string) =>
  send(path, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": method,
      "Access-Control-Request-Headers": requestHeaders,
    },
  });

const corsHeaders = (response: Response) =>
  [...response.headers.keys()].filter((name) => name.startsWith("access-control-"));

const officialClientOrigins = [
  ["Chrome extension", "chrome-extension://nngceckbapebfimnlniiiahkandclblb"],
  ["Chrome beta extension", "chrome-extension://hccnnhgbibccigepcmlgppchkpfdophk"],
  ["Edge extension", "chrome-extension://jbkfoedolllekgbhcbcoahefnbanhhlh"],
  ["Opera extension", "chrome-extension://ccnckbpmaceehanjmeomladnmlffdjgn"],
  ["Firefox extension", "moz-extension://2c127fa4-62c7-7e4f-90e5-472b45eecfdc"],
  ["Safari extension", "safari-web-extension://E5F3B0A2-6C1D-4B7E-9A38-0D2F4C6B8E11"],
  ["desktop app, custom scheme", "bw-desktop-file://bundle"],
  ["desktop app, file scheme", "file://"],
] as const;

const otherOrigins = [
  ["a website", "https://evil.example.com"],
  ["an opaque origin", "null"],
  ["another Chrome extension", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
  ["a website named after an allowed origin", "https://file"],
  ["a host after the file scheme", "file://evil.example.com"],
  ["another host on the desktop scheme", "bw-desktop-file://evil"],
  ["a Firefox extension origin without a UUID", "moz-extension://evil.example.com"],
  [
    "a Firefox extension origin with a suffix",
    "moz-extension://2c127fa4-62c7-7e4f-90e5-472b45eecfdc.evil.example.com",
  ],
] as const;

// What bitwarden/clients sets in libs/common/src/services/api.service.ts and
// auth/services/devices-api.service.implementation.ts, as a browser lists it in a preflight:
// lowercase, sorted, without the CORS-safelisted ones.
const officialClientRequests = [
  [
    "sync",
    "/api/sync",
    "GET",
    "authorization,bitwarden-client-name,bitwarden-client-version,bitwarden-package-type,cache-control,device-type,is-prerelease,pragma",
  ],
  [
    "known device check",
    "/api/devices/knowndevice",
    "GET",
    "bitwarden-client-name,bitwarden-client-version,cache-control,device-identifier,device-type,pragma,x-device-identifier,x-request-email",
  ],
  [
    "prelogin",
    "/identity/accounts/prelogin",
    "POST",
    "bitwarden-client-name,bitwarden-client-version,content-type,device-identifier,device-type",
  ],
  [
    "folder update",
    "/api/folders/1",
    "PUT",
    "authorization,bitwarden-client-name,bitwarden-client-version,content-type,device-type",
  ],
  [
    "folder removal",
    "/api/folders/1",
    "DELETE",
    "authorization,bitwarden-client-name,bitwarden-client-version,device-type",
  ],
] as const;

describe("CORS for the official clients", () => {
  describe.each(officialClientOrigins)("%s", (_client, origin) => {
    it.each(officialClientRequests)(
      "passes the preflight of the %s request",
      async (_request, path, method, requestHeaders) => {
        const response = await preflight(path, origin, method, requestHeaders);

        expect(response.status).toBe(204);
        expect(response.headers.get("access-control-allow-origin")).toBe(origin);
        expect(response.headers.get("access-control-allow-credentials")).toBe("true");
        expect(response.headers.get("access-control-allow-methods")?.split(",")).toContain(method);
        expect(response.headers.get("access-control-allow-headers")).toBe(requestHeaders);
        expect(response.headers.get("vary")).toContain("Origin");
      },
    );

    it.each([
      ["a successful", "/api/alive", 200],
      ["a not found", "/identity/nope", 404],
    ])("lets the client read %s response", async (_kind, path, status) => {
      const response = await send(path, { headers: { Origin: origin } });

      expect(response.status).toBe(status);
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
      expect(response.headers.get("vary")).toContain("Origin");
    });
  });

  describe.each(otherOrigins)("%s", (_kind, origin) => {
    it("gets no allow header in a preflight", async () => {
      const response = await preflight("/api/sync", origin, "GET", "authorization");

      expect(corsHeaders(response)).toEqual([]);
    });

    it("gets no allow header in a response", async () => {
      const response = await send("/api/alive", { headers: { Origin: origin } });

      expect(corsHeaders(response)).toEqual([]);
      expect(response.headers.get("vary")).toContain("Origin");
    });
  });

  it("does not open the Credhold API, which the official clients never call", async () => {
    const response = await preflight("/credhold/v1/nope", "file://", "GET", "authorization");

    expect(corsHeaders(response)).toEqual([]);
  });
});
