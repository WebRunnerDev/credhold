import { useLayoutEffect, useRef } from "react";

export interface RowsProps<Row> {
  rows: Row[];
  /** The keys of those that have to be corrected. */
  faults: number[];
  isBusy: boolean;
  onChange: (rows: Row[]) => void;
}

export const replace = <Row extends { key: number }>(rows: Row[], row: Row) =>
  rows.map((other) => (other.key === row.key ? row : other));

/** Puts the keyboard where the user goes on after a row was added or removed. */
export function useNextFocus() {
  const next = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (next.current) document.getElementById(next.current)?.focus();
    next.current = undefined;
  });
  return (id: string) => {
    next.current = id;
  };
}
