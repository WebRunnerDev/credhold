import type { GeneratedPassword, PasswordOptions } from "@credhold/crypto";
import RefreshCw from "lucide-react/icons/refresh-cw";
import { type KeyboardEvent, useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { CheckboxField } from "../components/ui/checkbox-field";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { Input } from "../components/ui/input";
import { Range } from "../components/ui/range";
import { FieldNote } from "../components/ui/text-field";
import { getAccess } from "../session/access";
import { useText } from "../shell/preferences";
import { useRunningText } from "./use-running-text";

const LENGTH = { min: 8, max: 64 };
const LENGTH_ID = "generator-length";
const NOTE_ID = "generator-note";

const SETS = {
  hasUppercase: "uppercase",
  hasLowercase: "lowercase",
  hasDigits: "digits",
  hasSymbols: "symbols",
} as const;
const SET_NAMES = Object.keys(SETS) as (keyof typeof SETS)[];

const START: PasswordOptions = {
  ...{ length: 20, hasUppercase: true, hasLowercase: true, hasDigits: true, hasSymbols: true },
  hasNoLookalikes: false,
};

interface PasswordGeneratorProps {
  onUse: (password: string) => void;
  onClose: () => void;
}

/** Makes a password by the user's choice and puts it into the form only when they say so. */
export function PasswordGenerator({ onUse, onClose }: PasswordGeneratorProps) {
  const { recordForm } = useText();
  const { generator: text } = recordForm;
  const [options, setOptions] = useState(START);
  /** Another one for every password that the user asks for without a change of the options. */
  const [attempt, setAttempt] = useState(0);
  const { generated, hasFailed, attempt: made } = useGenerated(options, attempt);
  const shown = useRunningText(generated?.password ?? "", made);
  const isEmpty = !SET_NAMES.some((name) => options[name]);
  const change = (part: Partial<PasswordOptions>) => setOptions({ ...options, ...part });

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // The panel stands inside the form of the record, and Enter here must not save it.
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
    if (event.key === "Escape") onClose();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in every browser
    <div
      role="group"
      aria-label={text.title}
      onKeyDown={onKeyDown}
      className="grid animate-open-layer gap-zsd-lg rounded-zsd-sm border border-input bg-popover p-zsd-lg text-popover-foreground"
    >
      <div className="grid gap-zsd-xs">
        <div className="flex items-center justify-between gap-zsd-sm">
          <p className="font-zsd-label-md text-zsd-label-md">{text.result}</p>
          <IconButton label={text.another} onClick={() => setAttempt(attempt + 1)}>
            <Icon of={RefreshCw} />
          </IconButton>
        </div>
        {/* design-check-ignore-next-line size-value: as high as the longest password, so that nothing below moves with the length */}
        <p className="min-h-[calc(3lh+2*var(--zsd-spacing-sm)+2px)] break-all rounded-zsd-sm border border-input bg-muted px-zsd-md py-zsd-sm font-zsd-data-md text-zsd-data-md">
          {isEmpty ? <span className="text-muted-foreground">{text.nothing}</span> : shown}
        </p>
        <FieldNote
          // Another element for every failure, or the same words again would not be announced.
          key={hasFailed ? `failed-${made}` : "note"}
          id={NOTE_ID}
          isError={isEmpty || hasFailed}
          role={isEmpty || hasFailed ? "alert" : undefined}
        >
          {isEmpty ? text.noSets : hasFailed ? text.failed : text.strength(generated?.bits ?? 0)}
        </FieldNote>
      </div>
      <LengthField length={options.length} onChange={(length) => change({ length })} />
      <div>
        <div className="grid zsd-md:grid-cols-2 zsd-md:gap-x-zsd-lg">
          {SET_NAMES.map((name) => (
            <CheckboxField
              key={name}
              id={`generator-${name}`}
              label={text[SETS[name]]}
              checked={options[name]}
              onChange={({ target }) => change({ [name]: target.checked })}
            />
          ))}
        </div>
        <CheckboxField
          id="generator-lookalikes"
          label={text.noLookalikes}
          checked={options.hasNoLookalikes}
          onChange={({ target }) => change({ hasNoLookalikes: target.checked })}
        />
      </div>
      <div className="flex flex-wrap gap-zsd-sm">
        <Button
          variant="secondary"
          disabled={isEmpty || !generated}
          aria-describedby={isEmpty ? NOTE_ID : undefined}
          onClick={() => generated && onUse(generated.password)}
        >
          {text.use}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {text.close}
        </Button>
      </div>
    </div>
  );
}

interface Generated {
  generated?: GeneratedPassword;
  hasFailed: boolean;
  /** The attempt that it came from, while the next one may be under way. */
  attempt?: number;
}

/** The password for these options, made anew at every change of them and at every attempt. */
function useGenerated(options: PasswordOptions, attempt: number) {
  const [result, setResult] = useState<Generated>({ hasFailed: false });
  useEffect(() => {
    let isLate = false;
    const show = (generated?: GeneratedPassword, hasFailed = false) => {
      if (!isLate) setResult({ generated, hasFailed, attempt });
    };
    if (SET_NAMES.some((name) => options[name])) {
      getAccess()
        .generatePassword(options)
        .then(show, () => show(undefined, true));
    } else show();
    return () => {
      isLate = true;
    };
  }, [options, attempt]);
  return result;
}

interface LengthFieldProps {
  length: number;
  onChange: (length: number) => void;
}

function LengthField({ length, onChange }: LengthFieldProps) {
  const { generator: text } = useText().recordForm;
  /** What is being typed: on the way to 24 there is a 2, which is no length. */
  const [typed, setTyped] = useState<string>();
  const type = (value: string) => {
    setTyped(value);
    const number = Number(value);
    if (Number.isInteger(number) && number >= LENGTH.min && number <= LENGTH.max) onChange(number);
  };
  const settle = () => {
    const number = Math.round(Number(typed));
    if (typed && number) onChange(Math.min(Math.max(number, LENGTH.min), LENGTH.max));
    setTyped(undefined);
  };
  return (
    <div className="grid gap-zsd-xs">
      <label htmlFor={LENGTH_ID} className="font-zsd-label-md text-zsd-label-md">
        {text.length}
      </label>
      <div className="flex items-center gap-zsd-lg">
        <Range
          id={LENGTH_ID}
          {...LENGTH}
          value={length}
          onChange={({ target }) => onChange(Number(target.value))}
        />
        <Input
          type="number"
          aria-label={text.lengthAsNumber}
          {...LENGTH}
          value={typed ?? length}
          onChange={({ target }) => type(target.value)}
          onBlur={settle}
          className="w-auto shrink-0 font-zsd-data-md"
        />
      </div>
    </div>
  );
}
