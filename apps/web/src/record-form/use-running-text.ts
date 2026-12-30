import { useEffect, useRef, useState } from "react";
import { durationOf, isStill } from "../lib/motion";

/** Only a decoration, so any random numbers will do. */
const CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
const anyCharacter = () => CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)] ?? "";

/**
 * The characters run and stop from left to right at the text. That happens when `run` changes. A
 * change of the text alone shows it at once.
 */
export function useRunningText(text: string, run: number): string {
  const [shown, setShown] = useState(text);
  const lastRun = useRef<number>(undefined);
  useEffect(() => {
    const hasMotion = lastRun.current !== run && !isStill();
    lastRun.current = run;
    if (!text || !hasMotion) {
      setShown(text);
      return;
    }
    const duration = durationOf("slow");
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const stopped = Math.floor((Math.max(now - start, 0) / duration) * text.length);
      const running = Array.from({ length: Math.max(text.length - stopped, 0) }, anyCharacter);
      setShown(text.slice(0, stopped) + running.join(""));
      if (stopped < text.length) frame = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [text, run]);
  return shown;
}
