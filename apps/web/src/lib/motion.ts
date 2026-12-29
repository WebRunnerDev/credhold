type Duration = "fast" | "base" | "slow" | "max";

/** The build shortens 180ms to .18s, so a duration comes in either unit. */
const inMilliseconds = (time: string) => Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000);

/** A value of DESIGN.md, by its name in theme.css without the prefix. */
export const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--zsd-${name}`).trim();

export const durationOf = (duration: Duration) =>
  inMilliseconds(token(`x-zsd-motion-duration-${duration}`));

/** Whether the user asked for no motion. */
export const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Moves an element by the Web Animations API with the durations and the curve of DESIGN.md. With
 * reduced motion it does nothing and returns null. For what CSS can do, use the classes instead.
 */
export function animate(element: Element, keyframes: Keyframe[], duration: Duration) {
  if (isStill()) return null;
  return element.animate(keyframes, {
    duration: durationOf(duration),
    easing: token("x-zsd-motion-easing-standard"),
  });
}
