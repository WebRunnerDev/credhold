import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

// From shadcn/ui (https://ui.shadcn.com, MIT), with the values of DESIGN.md.
export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn(
        "min-h-(--control-height) w-full min-w-0 rounded-zsd-sm border border-input bg-background px-zsd-md py-zsd-xs font-zsd-body-md text-foreground text-zsd-body-lg placeholder:text-muted-foreground read-only:bg-muted read-only:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive zsd-md:text-zsd-body-md",
        className,
      )}
      {...props}
    />
  );
}
