import type { LucideIcon } from "lucide-react";
import Monitor from "lucide-react/icons/monitor";
import Moon from "lucide-react/icons/moon";
import Sun from "lucide-react/icons/sun";
import type { ReactNode } from "react";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { dictionaries } from "../i18n/dictionaries";
import { LANGUAGES, type Language } from "../i18n/languages";
import { usePreferences, useText } from "./preferences";
import { MODES, type Mode } from "./stored-preferences";

/** A user who took the wrong language by mistake has to be able to read the way back. */
const LANGUAGE_NAMES: Record<Language, string> = { ru: "Русский", en: "English" };
const MODE_ICONS: Record<Mode, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };

const after = <Value,>(values: readonly Value[], value: Value) =>
  values[(values.indexOf(value) + 1) % values.length] as Value;

/** All the choices from the md breakpoint up, and one button for the next choice below it. */
export function LanguageSwitch() {
  const { shell } = useText();
  const { language, choose } = usePreferences();
  const next = after(LANGUAGES, language);
  // The visible code comes first in the name: people who control the browser by voice say it.
  const nameOf = (code: Language, name: string) => `${code.toUpperCase()}, ${name}`;
  return (
    <>
      <Segments legend={shell.language}>
        {LANGUAGES.map((code) => (
          <Segment
            key={code}
            label={nameOf(code, LANGUAGE_NAMES[code])}
            lang={code}
            pressed={code === language}
            onClick={() => choose({ language: code })}
          >
            {code.toUpperCase()}
          </Segment>
        ))}
      </Segments>
      <IconButton
        label={nameOf(next, dictionaries[next].shell.switchToThis)}
        lang={next}
        className="zsd-md:hidden"
        onClick={() => choose({ language: next })}
      >
        {next.toUpperCase()}
      </IconButton>
    </>
  );
}

export function ModeSwitch() {
  const { shell } = useText();
  const { mode, choose } = usePreferences();
  return (
    <>
      <Segments legend={shell.mode}>
        {MODES.map((name) => {
          return (
            <Segment
              key={name}
              label={shell.modes[name]}
              pressed={name === mode}
              onClick={() => choose({ mode: name })}
            >
              <Icon of={MODE_ICONS[name]} />
            </Segment>
          );
        })}
      </Segments>
      <IconButton
        label={shell.currentMode(shell.modes[mode])}
        className="zsd-md:hidden"
        onClick={() => choose({ mode: after(MODES, mode) })}
      >
        <Icon of={MODE_ICONS[mode]} />
      </IconButton>
    </>
  );
}

function Segments({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="hidden rounded-zsd-sm border border-input zsd-md:flex">
      <legend className="sr-only">{legend}</legend>
      {children}
    </fieldset>
  );
}

interface SegmentProps {
  label: string;
  lang?: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}

function Segment({ pressed, ...props }: SegmentProps) {
  return (
    <IconButton
      aria-pressed={pressed}
      className="aria-pressed:border-foreground aria-pressed:bg-zsd-surface-raised aria-pressed:text-foreground"
      {...props}
    />
  );
}
