import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

const TRACK =
  "[&::-webkit-slider-runnable-track]:h-zsd-xs [&::-webkit-slider-runnable-track]:bg-input [&::-moz-range-track]:h-zsd-xs [&::-moz-range-track]:bg-input";
const THUMB =
  "[&::-webkit-slider-thumb]:mt-[calc((var(--zsd-spacing-xs)-var(--zsd-spacing-xl))/2)] [&::-webkit-slider-thumb]:box-border [&::-webkit-slider-thumb]:h-zsd-xl [&::-webkit-slider-thumb]:w-zsd-lg [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-zsd-sm [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-primary-foreground [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:h-zsd-xl [&::-moz-range-thumb]:w-zsd-lg [&::-moz-range-thumb]:rounded-zsd-sm [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-primary-foreground [&::-moz-range-thumb]:bg-primary";

/** A slider. It needs a label, and an input beside it for whoever wants the exact number. */
export function Range({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="range"
      className={cn(
        "min-h-(--control-height) w-full min-w-0 cursor-pointer appearance-none bg-transparent",
        TRACK,
        THUMB,
        className,
      )}
      {...props}
    />
  );
}
