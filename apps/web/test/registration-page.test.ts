import { describe, expect, it } from "vitest";
import { send } from "./send";

const open = async (path: string, language: string) => {
  const response = await send(path, { headers: { "Accept-Language": language } });
  expect(response.status).toBe(200);
  return response.text();
};

const inputs = (html: string) => [...html.matchAll(/<input[^>]*>/g)].map(([tag]) => tag);

describe("the page of registration", () => {
  it.each([
    ["en", "Create an account", "The master password cannot be recovered."],
    ["ru", "Создание аккаунта", "Мастер-пароль нельзя восстановить."],
  ])("warns before the master password in %s", async (language, title, warning) => {
    const html = await open("/register", language);

    expect(html).toContain(`<title>${title} · Credhold</title>`);
    const place = html.indexOf(warning);
    expect(place).toBeGreaterThan(0);
    expect(place).toBeLessThan(html.indexOf('type="password"'));
  });

  it("tells password managers what each field is for", async () => {
    const purposes = inputs(await open("/register", "en")).map(
      (tag) => tag.match(/autoComplete="([^"]*)"/i)?.[1],
    );

    expect(purposes).toEqual(["username", "name", "new-password", "new-password", undefined]);
  });

  it("cannot put the password into an address before its code has loaded", async () => {
    const html = await open("/register", "en");

    // The browser sends a form by itself, and only fields with a name, when it has a submit button.
    expect(inputs(html).filter((tag) => / name=/.test(tag))).toEqual([]);
    expect(html).not.toContain('type="submit"');
  });

  it.each(["/", "/licenses"])("is in the navigation of %s", async (path) => {
    const nav = (await open(path, "en")).match(/<nav.*?<\/nav>/s)?.[0];

    expect(nav).toContain('href="/register"');
  });

  it("is what the home page offers", async () => {
    const main = (await open("/", "en")).match(/<main.*<\/main>/s)?.[0];

    expect(main).toContain('href="/register"');
    expect(main).not.toContain("You cannot register");
  });
});
