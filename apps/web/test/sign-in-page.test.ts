import { describe, expect, it } from "vitest";
import { send } from "./send";

const open = async (path: string, language = "en") => {
  const response = await send(path, { headers: { "Accept-Language": language } });
  expect(response.status).toBe(200);
  return response.text();
};

const inputs = (html: string) => [...html.matchAll(/<input[^>]*>/g)].map(([tag]) => tag);

describe("the page of sign-in", () => {
  it.each([
    ["en", "Sign in"],
    ["ru", "Вход"],
  ])("has its title in %s", async (language, title) => {
    expect(await open("/sign-in", language)).toContain(`<title>${title} · Credhold</title>`);
  });

  it("tells password managers what each field is for", async () => {
    const purposes = inputs(await open("/sign-in")).map(
      (tag) => tag.match(/autoComplete="([^"]*)"/i)?.[1],
    );

    expect(purposes).toEqual(["username", "current-password"]);
  });

  it("cannot put the password into an address before its code has loaded", async () => {
    const html = await open("/sign-in");

    // The browser sends a form by itself, and only fields with a name, when it has a submit button.
    expect(inputs(html).filter((tag) => / name=/.test(tag))).toEqual([]);
    expect(html).not.toContain('type="submit"');
  });

  it.each(["/", "/register"])("is offered at %s", async (path) => {
    const main = (await open(path)).match(/<main.*<\/main>/s)?.[0];

    expect(main).toContain('href="/sign-in"');
  });
});

describe("the page of the vault", () => {
  it("comes from the server with neither a form nor records: only the browser knows the session", async () => {
    const html = await open("/vault");

    expect(inputs(html)).toEqual([]);
    expect(html).toContain("Opening the vault…");
    expect(html).not.toContain("All records");
  });
});
