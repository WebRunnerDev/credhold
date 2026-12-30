import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "title"> & {
  /** The accessible name and the tooltip. */
  label: string;
};

/** A square action with an icon or a short code in place of a text. */
export function IconButton({ className, label, type = "button", ...props }: IconButtonProps) {
  return (
    <button
      data-slot="icon-button"
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-(--control-height) shrink-0 cursor-pointer items-center justify-center rounded-zsd-sm border border-transparent font-zsd-label-md text-muted-foreground text-zsd-label-md transition-[background-color] hover:bg-muted hover:text-foreground active:translate-y-px disabled:translate-y-0 disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
