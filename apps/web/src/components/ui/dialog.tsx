import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/class-names";

// From shadcn/ui (https://ui.shadcn.com, MIT), with the values of DESIGN.md. It has no cross in the
// corner: put a DialogClose among the actions, since on a phone the dialog leaves no scrim to press.
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-(--zsd-x-zsd-elevation-scrim) zsd-md:p-zsd-lg"
      >
        <DialogPrimitive.Content
          data-slot="dialog-content"
          className={cn(
            "grid min-h-full w-full animate-open-layer content-start gap-zsd-lg bg-popover p-zsd-xl text-popover-foreground zsd-md:min-h-0 zsd-md:max-w-(--zsd-x-zsd-layout-dialog-max) zsd-md:rounded-zsd-sm zsd-md:border zsd-md:border-input",
            className,
          )}
          {...props}
        />
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  );
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-wrap justify-end gap-zsd-sm", className)}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("wrap-anywhere font-zsd-headline-md text-zsd-headline-md", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("wrap-anywhere text-muted-foreground", className)}
      {...props}
    />
  );
}
