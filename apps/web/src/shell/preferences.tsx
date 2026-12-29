import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { type Dictionary, dictionaries } from "../i18n/dictionaries";
import { type Preferences, readPreferences, rememberPreference } from "./stored-preferences";

interface PreferencesContext extends Preferences {
  choose: (choice: Partial<Preferences>) => void;
}

const Context = createContext<PreferencesContext | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(readPreferences);
  const value = useMemo(
    () => ({
      ...preferences,
      choose(choice: Partial<Preferences>) {
        if (choice.language) rememberPreference("language", choice.language);
        if (choice.mode) rememberPreference("mode", choice.mode);
        setPreferences((before) => ({ ...before, ...choice }));
      },
    }),
    [preferences],
  );
  return <Context value={value}>{children}</Context>;
}

export function usePreferences(): PreferencesContext {
  const context = useContext(Context);
  if (!context) throw new Error("usePreferences needs a PreferencesProvider above it");
  return context;
}

/** The dictionary of the chosen language. */
export const useText = (): Dictionary => dictionaries[usePreferences().language];
