import { useEffect, useRef, useState } from "react";
import { durationOf, isStill } from "../lib/motion";

/** Only a decoration, so any random numbers will do. */
const CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
const anyCharacter = () => CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)] ?? "";

/**
 * The characters run and stop from left to right at the text. That happens once for every `run`, with
 * the first text that comes with it. Another text of the same run shows at once.
 */
export function useRunningText(text: string, run: number | undefined): string {
  const [shown, setShown] = useState(text);
  const lastRun = useRef<number>(undefined);
  useEffect(() => {
    const isNewRun = text !== "" && lastRun.current !== run;
    if (isNewRun) lastRun.current = run;
    if (!isNewRun || isStill()) {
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
