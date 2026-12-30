import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchIdle } from "./idle";

const MINUTE = 60_000;

let page: EventTarget;
beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = () => {
  const onIdle = vi.fn();
  return { onIdle, stop: watchIdle(onIdle) };
};
/** The computer sleeps: the time of day goes on, and timers stand still. */
const sleep = (time: number) => vi.setSystemTime(Date.now() + time);

it("tells once after 15 minutes without the user", () => {
  const { onIdle } = start();

  vi.advanceTimersByTime(15 * MINUTE - 1000);
  expect(onIdle).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(onIdle).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60 * MINUTE);
  expect(onIdle).toHaveBeenCalledTimes(1);
});

it.each(["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"])(
  "counts from the last %s",
  (event) => {
    const { onIdle } = start();

    vi.advanceTimersByTime(14 * MINUTE);
    page.dispatchEvent(new Event(event));
    vi.advanceTimersByTime(14 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
  },
);

it("does not take a look at the tab for activity", () => {
  const { onIdle } = start();

  vi.advanceTimersByTime(14 * MINUTE);
  page.dispatchEvent(new Event("focus"));
  page.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(MINUTE);

  expect(onIdle).toHaveBeenCalledTimes(1);
});

it.each(["pointermove", "keydown", "focus", "pageshow", "visibilitychange"])(
  "tells at the first %s after a long sleep, before any timer",
  (event) => {
    const { onIdle } = start();

    sleep(16 * MINUTE);
    page.dispatchEvent(new Event(event));

    expect(onIdle).toHaveBeenCalledTimes(1);
  },
);

it("tells within a second after a long sleep, though nobody touches anything", () => {
  const { onIdle } = start();

  sleep(16 * MINUTE);
  vi.advanceTimersByTime(1000);

  expect(onIdle).toHaveBeenCalledTimes(1);
});

it("is not put off by a clock that is set back", () => {
  const { onIdle } = start();

  sleep(-60 * MINUTE);
  vi.advanceTimersByTime(15 * MINUTE);

  expect(onIdle).toHaveBeenCalledTimes(1);
});

it("does not tell after it was stopped", () => {
  const { onIdle, stop } = start();

  stop();
  vi.advanceTimersByTime(16 * MINUTE);
  page.dispatchEvent(new Event("keydown"));

  expect(onIdle).not.toHaveBeenCalled();
});
