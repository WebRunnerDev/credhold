import Check from "lucide-react/icons/check";
import type { ComponentProps } from "react";
import { Icon } from "./icon";
import { FieldNote } from "./text-field";

type CheckboxFieldProps = Omit<ComponentProps<"input">, "id" | "type"> & {
  id: string;
  label: string;
  error?: string | false;
};

export function CheckboxField({ id, label, error, ...props }: CheckboxFieldProps) {
  const noteId = `${id}-note`;
  return (
    <div className="grid gap-zsd-xs">
      <label
        htmlFor={id}
        className="flex min-h-(--control-height) cursor-pointer items-start gap-zsd-sm py-zsd-sm has-disabled:cursor-not-allowed has-disabled:text-muted-foreground"
      >
        {/* design-check-ignore-next-line size-value: as high as a line of the label, to stand beside the first one */}
        <span className="grid h-lh shrink-0 place-items-center *:col-start-1 *:row-start-1">
          <input
            id={id}
            type="checkbox"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? noteId : undefined}
            className="peer size-zsd-lg cursor-pointer appearance-none rounded-zsd-sm border border-input bg-background checked:border-primary-foreground checked:bg-primary aria-invalid:border-destructive disabled:cursor-not-allowed disabled:border-border disabled:bg-muted"
            {...props}
          />
          <Icon
            of={Check}
            className="pointer-events-none hidden text-primary-foreground peer-checked:block peer-disabled:text-muted-foreground"
          />
        </span>
        <span className="wrap-anywhere min-w-0">{label}</span>
      </label>
      {error && (
        <FieldNote id={noteId} isError>
          {error}
        </FieldNote>
      )}
    </div>
  );
}
