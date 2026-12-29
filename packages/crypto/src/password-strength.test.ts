import { afterEach, expect, it, vi } from "vitest";
import { loadCrypto } from "./index";

const crypto = await loadCrypto();
const known = ["margarita.orlova@example.com", "Margarita Orlova"];

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["aaaaaaaaaaaa", 0],
  ["qwerty123456", 1],
  ["Password2026!", 2],
  ["correct horse battery staple", 4],
])("scores %s as %i of 4", async (password, score) => {
  expect(await crypto.scorePassword({ password, known })).toBe(score);
});

it("scores a password lower when it is made of what is known about its owner", async () => {
  const password = "zyxovbrelquon";
  expect(await crypto.scorePassword({ password, known })).toBe(4);

  for (const owner of ["zyxov.brelquon@example.com", "Zyxov Brelquon"]) {
    const score = await crypto.scorePassword({ password, known: [...known, owner] });
    expect(score, owner).toBeLessThan(3);
  }
});

it("gives nothing for a known text as it is, however long", async () => {
  const password = " Margarita.Orlova@Example.com";
  expect(await crypto.scorePassword({ password, known })).toBe(0);
});

it("sends the password nowhere", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);

  await crypto.scorePassword({ password: "correct horse battery staple", known });

  expect(fetch).not.toHaveBeenCalled();
});
