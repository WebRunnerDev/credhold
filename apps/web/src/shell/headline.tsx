import { cn } from "../lib/class-names";

const SIZES = {
  home: "zsd-md:text-zsd-headline-xl zsd-lg:text-zsd-headline-2xl",
  page: "zsd-md:text-zsd-headline-xl",
};
/** When the plate of each line starts. */
const STARTS = ["", "[animation-delay:60ms]", "[animation-delay:120ms]"];

interface HeadlineProps {
  lines: string[];
  size: keyof typeof SIZES;
  /** The accent is for the result of an action. */
  isResult?: boolean;
}

/** A very large title. On opening, a flat plate crosses each line and uncovers it. */
export function Headline({ lines, size, isResult = false }: HeadlineProps) {
  return (
    <h1
      className={cn(
        "font-zsd-headline-xl-narrow text-zsd-headline-xl-narrow zsd-md:font-zsd-headline-xl",
        SIZES[size],
      )}
    >
      {lines.map((line, index) => {
        const start = STARTS[index];
        return (
          // The lines are the same ones in another language, so they do not open again.
          <span key={index} data-quiet className="relative block w-fit max-w-full">
            <span
              className={cn(
                "wrap-anywhere block",
                isResult ? "animate-uncover-result" : "animate-uncover",
                start,
              )}
            >
              {/* The space keeps the words of two lines apart for a screen reader. */}
              {line}{" "}
            </span>
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 inset-y-zsd-xs [clip-path:inset(0_0_0_100%)]",
                isResult ? "animate-plate-result bg-primary" : "animate-plate bg-foreground",
                start,
              )}
            />
          </span>
        );
      })}
    </h1>
  );
}
