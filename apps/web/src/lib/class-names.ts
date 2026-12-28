import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const isTypography = (value: string) => /^zsd-(?:headline|body|label|data)-/.test(value);

// Without this, tailwind-merge takes text-zsd-label-md for a color and drops it beside a real one.
const merge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: [isTypography] }] } },
});

/** Joins class names. Of two that set the same thing, the later one wins. */
export const cn = (...inputs: ClassValue[]) => merge(clsx(inputs));
