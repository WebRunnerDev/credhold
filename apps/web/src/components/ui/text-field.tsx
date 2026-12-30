import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/class-names";
import { INPUT, Input } from "./input";

interface FieldProps {
  id: string;
  label: string;
  /** Gives way to the error, which has to say everything needed to correct the value. */
  help?: ReactNode;
  error?: string | false;
  /** The id of a message about this field that stands elsewhere, which makes the field invalid. */
  errorElsewhere?: string | false;
  /** Beside the input, such as a button that reveals the value. */
  action?: ReactNode;
}

type InputProps = Pick<ComponentProps<"input">, "id" | "aria-invalid" | "aria-describedby">;

/** A label and what is written below, tied to the input for assistive technology. */
function Field({
  children,
  ...props
}: FieldProps & { children: (inputProps: InputProps) => ReactNode }) {
  const { id, label, help, error, errorElsewhere, action } = props;
  const note = error || help;
  const noteId = `${id}-note`;
  return (
    <div className="grid gap-zsd-xs">
      <label htmlFor={id} className="font-zsd-label-md text-zsd-label-md">
        {label}
      </label>
      <div className="flex gap-zsd-xs">
        {children({
          id,
          "aria-invalid": error || errorElsewhere ? true : undefined,
          "aria-describedby": cn(errorElsewhere, note && noteId) || undefined,
        })}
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

type With<Tag extends "input" | "textarea" | "select"> = FieldProps &
  Omit<ComponentProps<Tag>, "id">;

/** Splits what is about the field from what goes to the input itself. */
function split<Props extends FieldProps>({
  id,
  label,
  help,
  error,
  errorElsewhere,
  action,
  ...input
}: Props) {
  return { field: { id, label, help, error, errorElsewhere, action }, input };
}

/** A labeled input of one line. */
export function TextField(props: With<"input">) {
  const { field, input } = split(props);
  return <Field {...field}>{(own) => <Input {...own} {...input} />}</Field>;
}

/** A labeled input of several lines, which the user can make higher. */
export function TextAreaField(props: With<"textarea">) {
  const { field, input } = split(props);
  const className = cn(INPUT, "resize-y py-zsd-sm", input.className);
  return (
    <Field {...field}>
      {(own) => <textarea {...(own as object)} {...input} className={className} />}
    </Field>
  );
}

/** A labeled choice of one option. */
export function SelectField(props: With<"select">) {
  const { field, input } = split(props);
  // To CSS every select is read-only, and this one is not.
  const className = cn(
    INPUT,
    "cursor-pointer read-only:bg-background read-only:text-foreground",
    input.className,
  );
  return (
    <Field {...field}>
      {(own) => <select {...(own as object)} {...input} className={className} />}
    </Field>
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
