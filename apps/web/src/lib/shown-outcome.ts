import { type RefObject, useEffect } from "react";
import { animate } from "./motion";

/**
 * After an attempt that failed, takes the user to the reason, and moves what has to be corrected.
 * `attempts` counts the failed ones, and `alertId` is the id of the alert inside the form.
 */
export function useShownOutcome(
  form: RefObject<HTMLFormElement | null>,
  attempts: number,
  alertId: string,
) {
  useEffect(() => {
    if (attempts === 0 || !form.current) return;
    const alert = document.getElementById(alertId);
    const invalid = form.current.querySelector<HTMLElement>("[aria-invalid=true]");
    alert?.scrollIntoView({ block: "nearest" });
    const target = invalid ?? alert?.querySelector("button");
    target?.focus({ preventScroll: Boolean(alert) });
    for (const element of form.current.querySelectorAll("[aria-invalid=true], [data-error]")) {
      animate(element, [{ transform: "translateX(-6px)" }, { transform: "none" }], "base");
    }
  }, [form, attempts, alertId]);
}
