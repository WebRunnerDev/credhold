type Duration = "fast" | "base" | "slow" | "max";

/** The build shortens 180ms to .18s, so a duration comes in either unit. */
const inMilliseconds = (time: string) => Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000);

/**
 * Moves an element by the Web Animations API with the durations and the curve of DESIGN.md. With
 * reduced motion it does nothing and returns null. For what CSS can do, use the classes instead.
 */
export function animate(element: Element, keyframes: Keyframe[], duration: Duration) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(`--zsd-x-zsd-motion-${name}`).trim();
  return element.animate(keyframes, {
    duration: inMilliseconds(token(`duration-${duration}`)),
    easing: token("easing-standard"),
  });
}
