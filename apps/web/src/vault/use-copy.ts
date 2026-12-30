import { useEffect, useRef, useState } from "react";
import type { RecordField } from "./record-fields";

const SHOWN_FOR_MS = 2500;

export interface CopyResult {
  /** Of the field. */
  id: string;
  label: string;
  isCopied: boolean;
  /** Another one for every copy, also of the same field. */
  attempt: number;
}

/**
 * Copies a field, and only then tells how it went. The clipboard is not cleared afterwards: the page
 * could do it only while it is open and has the focus, so it promises nothing of the kind.
 */
export function useCopy() {
  const [result, setResult] = useState<CopyResult>();
  const attempts = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async ({ id, label, value }: RecordField) => {
    attempts.current += 1;
    const attempt = attempts.current;
    // It is absent on a page without HTTPS.
    const isCopied = await Promise.resolve()
      .then(() => navigator.clipboard.writeText(value))
      .then(
        () => true,
        () => false,
      );
    // A later copy has its own result.
    if (attempt !== attempts.current) return;
    clearTimeout(timer.current);
    setResult({ id, label, isCopied, attempt });
    // A failure stays: the user has something to read and to do.
    if (isCopied) timer.current = setTimeout(() => setResult(undefined), SHOWN_FOR_MS);
  };
  return { copy, result };
}
