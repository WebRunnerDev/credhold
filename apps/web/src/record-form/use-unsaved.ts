import { useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAccess } from "../session/access";
import { isChanged, type RecordDraft } from "./draft";
import type { OpenForm } from "./open-form";

/**
 * The open form and its unsaved changes. Whatever would close the form goes through `leave`, which
 * asks first if there is something to lose. A lock does not ask: it takes the changes along.
 */
export function useUnsaved(restored: OpenForm | undefined) {
  const [form, setForm] = useState(restored && { ...restored, key: 0 });
  /** The next key. With the one before, React would go on with the form that the user has left. */
  const nextKey = useRef(1);
  /** As it is in the form now. */
  const draft = useRef<RecordDraft | undefined>(restored?.draft);
  /** The draft that the user is asked about. */
  const [asked, setAsked] = useState<RecordDraft>();
  const [isSaving, setSaving] = useState(false);
  const answer = useRef<(isLeaving: boolean) => void>(undefined);

  const isDirty = useCallback(() => draft.current !== undefined && isChanged(draft.current), []);
  const open = useCallback((next: OpenForm) => {
    draft.current = next.draft;
    setSaving(false);
    setForm({ ...next, key: nextKey.current++ });
  }, []);
  const write = useCallback((next: RecordDraft) => {
    // It has become the draft of a new record, in the same form.
    if (draft.current?.form !== next.form) setForm((now) => now && { ...now, draft: next });
    draft.current = next;
  }, []);

  const settle = useCallback((isLeaving: boolean) => {
    setAsked(undefined);
    answer.current?.(isLeaving);
    answer.current = undefined;
  }, []);
  /** Without a question. One that is open goes with the form, and so does what waits for the answer. */
  const close = useCallback(() => {
    settle(false);
    draft.current = undefined;
    setSaving(false);
    setForm(undefined);
  }, [settle]);
  /** Closes the form, unless the user wants to keep it. */
  const mayLeave = useCallback(async () => {
    if (isDirty()) {
      settle(false);
      const isLeaving = await new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setAsked(draft.current);
      });
      if (!isLeaving) return false;
    }
    close();
    return true;
  }, [isDirty, settle, close]);

  /**
   * Closes the form and does the action: at once and with true, or with false after the user has
   * agreed.
   */
  const leave = useCallback(
    (action: () => void) => {
      if (isDirty()) {
        void mayLeave().then((isLeaving) => isLeaving && action());
        return false;
      }
      close();
      action();
      return true;
    },
    [isDirty, mayLeave, close],
  );

  useEffect(() => {
    const stop = getAccess().followDraft(() => (isDirty() ? draft.current : undefined));
    return () => {
      stop();
      // The router may be waiting for the answer, and the page is where it was.
      answer.current?.(false);
    };
  }, [isDirty]);

  const shouldBlockFn = useCallback(
    async () => isDirty() && !(await mayLeave()),
    [isDirty, mayLeave],
  );
  useBlocker({ shouldBlockFn, enableBeforeUnload: isDirty });

  const getDraft = useCallback(() => draft.current, []);
  return { form, getDraft, open, close, write, leave, asked, settle, isSaving, setSaving };
}
