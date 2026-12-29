/** After so long without the user the vault locks. */
export const IDLE_LIMIT_MS = 15 * 60_000;

const CHECK_EVERY_MS = 1000;

/** What only a person at this tab does. Coming back to the tab is not among them. */
const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"];

/**
 * Two clocks: the first goes on while the computer sleeps, and the second does not turn back when
 * somebody sets the time.
 */
const clocks = () => ({ wall: Date.now(), steady: performance.now() });

/**
 * Calls back once when the user has done nothing in this tab for too long, and then watches no more.
 * Returns what stops it. It looks at the time every second instead of waiting for the end: timers
 * stand still while the computer sleeps, and browsers hold them back in a hidden tab.
 */
export function watchIdle(onIdle: () => void): () => void {
  let last = clocks();
  const stopping = new AbortController();
  const { signal } = stopping;

  const isOver = () => {
    const now = clocks();
    return Math.max(now.wall - last.wall, now.steady - last.steady) >= IDLE_LIMIT_MS;
  };
  const check = () => {
    if (signal.aborted || !isOver()) return;
    stopping.abort();
    onIdle();
  };
  const onActivity = () => {
    // The first movement after a sleep comes too late.
    check();
    if (!signal.aborted) last = clocks();
  };

  const timer = setInterval(check, CHECK_EVERY_MS);
  signal.addEventListener("abort", () => clearInterval(timer));
  for (const event of ACTIVITY) {
    addEventListener(event, onActivity, { capture: true, passive: true, signal });
  }
  for (const event of ["focus", "pageshow", "visibilitychange"]) {
    addEventListener(event, check, { capture: true, signal });
  }
  return () => stopping.abort();
}
