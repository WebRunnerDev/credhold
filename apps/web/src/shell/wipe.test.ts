import { afterEach, expect, it, vi } from "vitest";
import { wipeBetween } from "./wipe";

afterEach(() => {
  vi.unstubAllGlobals();
});

const go = (from: string | undefined, to: string, { reducedMotion = false } = {}) => {
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  return wipeBetween({
    fromLocation: from === undefined ? undefined : { pathname: from },
    toLocation: { pathname: to },
    pathChanged: from !== to,
  });
};

it("wipes between home and registration, both ways", () => {
  expect(go("/", "/register")).toEqual(["wipe"]);
  expect(go("/register", "/")).toEqual(["wipe"]);
});

it.each([
  ["another page", "/", "/licenses"],
  ["the same page", "/", "/"],
  ["the first page", undefined, "/register"],
])("changes at once: %s", (_, from, to) => {
  expect(go(from, to)).toBe(false);
});

it("changes at once with reduced motion", () => {
  expect(go("/", "/register", { reducedMotion: true })).toBe(false);
});
