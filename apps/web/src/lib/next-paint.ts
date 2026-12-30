/** Waits until the browser has drawn what the page shows now. */
export const nextPaint = () =>
  new Promise<void>((resolve) => {
    // The callback comes before the drawing of its frame, and a task that it adds comes after.
    requestAnimationFrame(() => setTimeout(resolve));
  });
