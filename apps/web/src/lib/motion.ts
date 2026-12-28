type Duration = "fast" | "base" | "slow" | "max";

/**
 * Moves an element by the Web Animations API with the durations and the curve of DESIGN.md. With
 * reduced motion it does nothing and returns null. For what CSS can do, use the classes instead.
 */
export function animate(element: Element, keyframes: Keyframe[], duration: Duration) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(`--zsd-x-zsd-motion-${name}`).trim();
  return element.animate(keyframes, {
    duration: Number.parseFloat(token(`duration-${duration}`)),
    easing: token("easing-standard"),
  });
}
