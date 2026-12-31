import { type RefObject, useLayoutEffect } from "react";
import { animate } from "../lib/motion";

/** The parts of a record appear one after another, those that are on the screen. */
export function useSequence(element: RefObject<HTMLElement | null>, isStill: boolean) {
  useLayoutEffect(() => {
    if (isStill) return;
    const parts = [...(element.current?.querySelectorAll("[data-step]") ?? [])];
    const inView = parts.filter((part) => part.getBoundingClientRect().top < innerHeight);
    for (const [step, part] of inView.entries()) {
      animate(part, [{ transform: "translateX(12px)", opacity: 0 }, {}], "base", step);
    }
  }, []);
}
