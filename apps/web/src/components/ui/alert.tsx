import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

const alertVariants = cva(
  "wrap-anywhere grid w-full justify-items-start gap-zsd-sm p-zsd-md [&_:focus-visible]:outline-current",
  {
    variants: {
      variant: {
        error: "bg-destructive text-zsd-on-error",
        warning: "bg-zsd-warning text-zsd-on-warning",
        success: "border border-zsd-success bg-zsd-surface-raised text-zsd-success",
      },
    },
  },
);

type AlertProps = ComponentProps<"div"> & Required<VariantProps<typeof alertVariants>>;

/** Give it `role="alert"` when it appears in answer to an action. */
export function Alert({ className, variant, ...props }: AlertProps) {
  return <div className={cn(alertVariants({ variant }), className)} {...props} />;
}
