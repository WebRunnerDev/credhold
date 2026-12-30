import { useEffect, useRef } from "react";
import { usePreferences } from "../shell/preferences";
import type { Box, FieldLook } from "./field";
import { FieldPainter } from "./painter";

const SPARSE: FieldLook = {
  density: 0.35,
  plates: [
    [0, 0.44, 0.2, 0.74],
    [0.2, 0.74, 0.34, 0.88],
  ],
};

const LOOKS = {
  home: {
    density: 0.9,
    plates: [
      [0.58, 0, 0.74, 0.3],
      [0.74, 0.3, 1, 0.52],
      [0, 0.14, 0.12, 0.26],
    ],
  },
  "sign-up": SPARSE,
  /** Sign-in and unlock. */
  access: SPARSE,
} satisfies Record<string, FieldLook>;

const quietElements = () => document.querySelectorAll("[data-quiet]");

/**
 * A field of characters like ciphertext behind the whole page. It keeps away from every element
 * marked with `data-quiet`: a text or a form of the page has to carry the mark.
 */
export function Background({ of: page }: { of: keyof typeof LOOKS }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<FieldPainter>(undefined);
  const { mode } = usePreferences();

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const field = new FieldPainter(element, LOOKS[page]);
    painter.current = field;
    let place = { left: 0, top: 0 };

    const fit = () => {
      const { left, top, width, height } = element.getBoundingClientRect();
      place = { left: left + scrollX, top: top + scrollY };
      const boxes = [...quietElements()].map((quiet): Box => {
        const box = quiet.getBoundingClientRect();
        return {
          left: box.left - left,
          top: box.top - top,
          right: box.right - left,
          bottom: box.bottom - top,
        };
      });
      field.fit(width, height, boxes);
    };
    // Also calls once for each element at the start.
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    for (const quiet of quietElements()) sizes.observe(quiet);

    const onPointer = ({ pageX, pageY }: PointerEvent) =>
      field.touch(pageX - place.left, pageY - place.top);
    const restyle = () => field.restyle();
    const settle = () => field.settle();
    const systemMode = matchMedia("(prefers-color-scheme: dark)");
    addEventListener("pointermove", onPointer, { passive: true });
    addEventListener("click", settle, true);
    addEventListener("keydown", settle, true);
    systemMode.addEventListener("change", restyle);
    document.fonts.load(field.font).then(restyle, () => {});

    fit();
    field.run();
    return () => {
      field.stop();
      sizes.disconnect();
      removeEventListener("pointermove", onPointer);
      removeEventListener("click", settle, true);
      removeEventListener("keydown", settle, true);
      systemMode.removeEventListener("change", restyle);
    };
  }, [page]);

  // The colors come from the styles of the mode.
  useEffect(() => painter.current?.restyle(), [mode]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 size-full"
    />
  );
}
