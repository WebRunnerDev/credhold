import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

// From shadcn/ui (https://ui.shadcn.com, MIT), with the values of DESIGN.md.
const buttonVariants = cva(
  "inline-flex min-h-(--control-height) shrink-0 cursor-pointer items-center justify-center gap-zsd-sm rounded-zsd-sm border px-zsd-md py-zsd-xs font-zsd-label-md text-zsd-label-md transition-[background-color] active:translate-y-px disabled:translate-y-0 disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground",
  {
    variants: {
      variant: {
        default:
          "border-primary-foreground bg-primary text-primary-foreground hover:bg-zsd-primary-hover active:bg-zsd-primary-hover",
        secondary:
          "border-input bg-secondary text-secondary-foreground hover:bg-zsd-surface-raised active:bg-zsd-surface-raised",
        destructive:
          "border-destructive bg-destructive text-zsd-on-error hover:border-zsd-error-hover hover:bg-zsd-error-hover active:bg-zsd-error-hover",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Button({
  className,
  variant,
  asChild = false,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const classes = cn(buttonVariants({ variant }), className);
  if (asChild) return <Slot.Root data-slot="button" className={classes} {...props} />;
  return <button data-slot="button" type={type} className={classes} {...props} />;
}
