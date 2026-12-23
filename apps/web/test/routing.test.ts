import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const send = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`https://vault.example.com${path}`, init));

describe("routing between the server API and the pages", () => {
  it("answers a protocol service endpoint from Hono", async () => {
    const response = await send("/api/alive");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("answers a page from Start", async () => {
    const response = await send("/");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("<h1>Credhold</h1>");
  });

  it.each([
    "/api",
    "/api/",
    "/api/nope",
    "/identity",
    "/identity/nope",
    "/credhold/v1",
    "/credhold/v1/nope",
    "/notifications",
    "/notifications/hub",
    "/icons",
    "/icons/example.com/icon.png",
  ])("answers the unknown server path %s from Hono", async (path) => {
    const response = await send(path);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Not found" });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "answers %s on an unknown server path from Hono",
    async (method) => {
      const response = await send("/identity/nope", { method });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: "Not found" });
    },
  );

  it.each(["/apiary", "/api-docs", "/identity-theft", "/iconset", "/credhold", "/credhold/v10"])(
    "leaves the lookalike path %s to Start",
    async (path) => {
      const response = await send(path);

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("text/html");
    },
  );
});
