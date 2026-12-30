import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/class-names";
import { Input } from "./input";

type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
  id: string;
  label: string;
  /** Gives way to the error, which has to say everything needed to correct the value. */
  help?: ReactNode;
  error?: string | false;
  /** The id of a message about this field that stands elsewhere, which makes the field invalid. */
  errorElsewhere?: string | false;
  /** Beside the input, such as a button that reveals the value. */
  action?: ReactNode;
};

/** A labeled input. What is written below it is tied to it for assistive technology. */
export function TextField({
  id,
  label,
  help,
  error,
  errorElsewhere,
  action,
  ...props
}: TextFieldProps) {
  const note = error || help;
  const noteId = `${id}-note`;
  return (
    <div className="grid gap-zsd-xs">
      <label htmlFor={id} className="font-zsd-label-md text-zsd-label-md">
        {label}
      </label>
      <div className="flex gap-zsd-xs">
        <Input
          id={id}
          aria-invalid={error || errorElsewhere ? true : undefined}
          aria-describedby={cn(errorElsewhere, note && noteId) || undefined}
          {...props}
        />
        {action}
      </div>
      {note && (
        <FieldNote id={noteId} isError={Boolean(error)}>
          {note}
        </FieldNote>
      )}
    </div>
  );
}

export function FieldNote({ isError, ...props }: ComponentProps<"p"> & { isError: boolean }) {
  return (
    <p
      data-error={isError || undefined}
      className={isError ? "text-destructive" : "text-muted-foreground"}
      {...props}
    />
  );
}

/** The typeface of a secret in an input. */
export const SECRET_INPUT =
  "font-zsd-data-lg text-zsd-data-lg zsd-md:font-zsd-data-md zsd-md:text-zsd-data-md";

/** For an input whose secret may be revealed. */
export const SECRET_FIELD = {
  // A revealed secret is a text to the browser, and some send texts away to check the spelling.
  spellCheck: false,
  autoCapitalize: "none",
  autoCorrect: "off",
  className: SECRET_INPUT,
};
