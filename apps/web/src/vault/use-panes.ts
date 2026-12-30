import { useLocation, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";
import { focusMainContent } from "../shell/main-content";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** On a narrow window the record is over the list. Which one it is never gets here. */
    isRecordOpen?: boolean;
  }
}

/** Whoever moves here has asked about unsaved changes already. */
const ASKED = { ignoreBlocker: true };

interface PanesOptions {
  /** Whether the vault opens with something in the pane of the record. */
  isRecordFirst: boolean;
  /** The user has gone back to the list. The same function every time. */
  onList: () => void;
}

/**
 * Below the md breakpoint there is room for the list or for the record. Opening a record there adds
 * a step to the history of the tab, so that Back leads to the list and not out of the vault.
 */
export function usePanes({ isRecordFirst, onList }: PanesOptions) {
  const { history } = useRouter();
  const isRecordOpen = useLocation({ select: ({ state }) => state.isRecordOpen === true });
  const recordPane = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  /** Goes to the record, if only the list is on the screen. */
  const showRecord = useCallback(() => {
    const isHidden = !recordPane.current?.getClientRects().length;
    if (!isHidden || history.location.state.isRecordOpen) return;
    history.push(history.location.href, { isRecordOpen: true }, ASKED);
  }, [history]);
  /** Goes to the list, if only the record is on the screen. */
  const showList = useCallback(() => {
    if (history.location.state.isRecordOpen) history.back(ASKED);
  }, [history]);

  // The step may be from before a lock or a reload, and nothing is selected yet.
  useEffect(() => {
    if (isRecordFirst) showRecord();
    else if (history.location.state.isRecordOpen) history.replace(history.location.href, {}, ASKED);
  }, [history, isRecordFirst, showRecord]);

  // What had the focus is not on the screen any more.
  useEffect(() => {
    if (isRecordOpen) recordPane.current?.focus({ preventScroll: true });
    else if (wasOpen.current) {
      onList();
      if (!recordPane.current?.getClientRects().length) {
        const row = document.querySelector<HTMLElement>("[data-record][aria-current]");
        if (row) row.focus({ preventScroll: true });
        else focusMainContent({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
      }
    }
    wasOpen.current = isRecordOpen;
  }, [isRecordOpen, onList]);

  return { recordPane, isRecordOpen, showRecord, showList };
}
