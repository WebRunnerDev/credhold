import { useLocation, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";
import type { Selection } from "./record-list";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** On a narrow window the record is over the list. Which one it is never gets here. */
    isRecordOpen?: boolean;
  }
}

/**
 * Below the md breakpoint there is room for the list or for the record. Opening a record there adds
 * a step to the history of the tab, so that Back leads to the list and not out of the vault.
 */
export function usePanes(onSelect: (selection: Selection) => void) {
  const { history } = useRouter();
  const isRecordOpen = useLocation({ select: ({ state }) => state.isRecordOpen === true });
  const recordPane = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  // The step may be from before a lock or a reload, and nothing is selected yet.
  useEffect(() => {
    if (history.location.state.isRecordOpen) history.replace(history.location.href, {});
  }, [history]);

  // What had the focus is not on the screen any more.
  useEffect(() => {
    if (isRecordOpen) recordPane.current?.focus({ preventScroll: true });
    else if (wasOpen.current && !recordPane.current?.getClientRects().length) {
      const row = document.querySelector<HTMLElement>("[data-record][aria-current]");
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    }
    wasOpen.current = isRecordOpen;
  }, [isRecordOpen]);

  const openRecord = useCallback(
    (id: string) => {
      onSelect({ id, isHeld: false });
      const isHidden = !recordPane.current?.getClientRects().length;
      if (isHidden) history.push(history.location.href, { isRecordOpen: true });
    },
    [history, onSelect],
  );
  const closeRecord = useCallback(() => history.back(), [history]);

  return { recordPane, isRecordOpen, openRecord, closeRecord };
}
