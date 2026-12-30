import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const isTypography = (value: string) => /^zsd-(?:headline|body|label|data)-/.test(value);
const isToken = (value: string) => value.startsWith("zsd-");

// tailwind-merge knows only the names of the default theme. It would take text-zsd-label-md for a
// color, and keep both p-zsd-md and p-zsd-xl.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [isToken],
      radius: [isToken],
      ease: [isToken],
      animate: [
        "open-layer",
        "appear",
        "unlock",
        "plate",
        "plate-result",
        "uncover",
        "uncover-result",
      ],
    },
    classGroups: {
      "font-size": [{ text: [isTypography] }],
      duration: [{ duration: [isToken] }],
      delay: [{ delay: [isToken] }],
    },
  },
});

/** Joins class names. Of two that set the same thing, the later one wins. */
export const cn = (...inputs: ClassValue[]) => merge(clsx(inputs));
