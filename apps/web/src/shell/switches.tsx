import type { LucideIcon } from "lucide-react";
import Monitor from "lucide-react/icons/monitor";
import Moon from "lucide-react/icons/moon";
import Sun from "lucide-react/icons/sun";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { dictionaries } from "../i18n/dictionaries";
import { LANGUAGES } from "../i18n/languages";
import { usePreferences, useText } from "./preferences";
import { MODES, type Mode } from "./stored-preferences";

const MODE_ICONS: Record<Mode, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };

const after = <Value,>(values: readonly Value[], value: Value) =>
  values[(values.indexOf(value) + 1) % values.length] as Value;

/** Shows the language that it switches to, in that language: a user who took the wrong one by mistake can read the way back. */
export function LanguageSwitch() {
  const { language, choose } = usePreferences();
  const next = after(LANGUAGES, language);
  const code = next.toUpperCase();
  return (
    <IconButton
      data-quiet
      // The visible code comes first in the name: people who control the browser by voice say it.
      label={`${code}, ${dictionaries[next].shell.switchToThis}`}
      lang={next}
      onClick={() => choose({ language: next })}
    >
      {code}
    </IconButton>
  );
}

/** Shows the current mode and goes on to the next one. */
export function ModeSwitch() {
  const { shell } = useText();
  const { mode, choose } = usePreferences();
  return (
    <IconButton
      data-quiet
      label={shell.currentMode(shell.modes[mode])}
      onClick={() => choose({ mode: after(MODES, mode) })}
    >
      <Icon of={MODE_ICONS[mode]} />
    </IconButton>
  );
}
