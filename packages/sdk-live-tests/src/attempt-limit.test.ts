import { expect, it } from "vitest";
import { waitOutLimit } from "./attempt-limit";

it("gets work of two requests through a server that gives back one attempt a second", async () => {
  let usedUpUntil = performance.now() + 1000;
  const request = () => {
    const now = performance.now();
    if (now < usedUpUntil) throw new Error("Too many attempts. Try again in 1 seconds.");
    // Room for as many requests as whole seconds have passed since it was used up.
    usedUpUntil = Math.max(usedUpUntil, now - 1000) + 1000;
  };
  const work = async () => {
    request();
    request();
    return "done";
  };
  expect(await waitOutLimit(work, 2)).toBe("done");
});
