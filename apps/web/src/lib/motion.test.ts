import { afterEach, expect, it, vi } from "vitest";
import { animate } from "./motion";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A browser with these values in its styles, and an element that notes how it was moved. */
function browserWith(styles: Record<string, string>) {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (name: string) => styles[name] ?? "",
  }));
  const element = { animate: vi.fn() };
  return { element: element as unknown as Element, moved: element.animate };
}

// The development server sends the first form, and the build shortens it to the second.
it.each(["180ms", ".18s", " 0.18s"])("runs for 180 ms when the styles say %s", (duration) => {
  const { element, moved } = browserWith({ "--zsd-x-zsd-motion-duration-base": duration });

  animate(element, [], "base");

  expect(moved).toHaveBeenCalledWith([], expect.objectContaining({ duration: 180 }));
});
