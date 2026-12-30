import { type RefObject, useEffect } from "react";
import { watchIdle } from "./idle";

export const PASSWORD_ID = "master-password";

export const inputOf = (form: HTMLFormElement, id: string) =>
  form.elements.namedItem(id) as HTMLInputElement;

/** Empties the master password in a form that the user has left: it would open the vault to anyone. */
export function useClearedPassword(form: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    const input = form.current && inputOf(form.current, PASSWORD_ID);
    const clear = () => {
      if (input) input.value = "";
    };
    let stop = () => {};
    const watch = () => {
      stop = watchIdle(() => {
        clear();
        watch();
      });
    };
    watch();
    // The browser may keep the page as it is, to show it again on Back.
    addEventListener("pagehide", clear);
    return () => {
      stop();
      removeEventListener("pagehide", clear);
      clear();
    };
  }, [form]);
}
