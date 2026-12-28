import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/class-names";

/**
 * An icon of Lucide in the size and the line width of DESIGN.md. Import each one from a file of its
 * own, `lucide-react/icons/sun`: the main file of the package loads all of them during development.
 */
export function Icon({ of: Glyph, className }: { of: LucideIcon; className?: string }) {
  return (
    <Glyph
      size={16}
      strokeWidth={1.5}
      nonScalingStroke
      aria-hidden
      className={cn("shrink-0", className)}
    />
  );
}
