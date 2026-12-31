import type { VaultRecord } from "@credhold/crypto";
import { memo } from "react";
import type { Dictionary } from "../i18n/dictionaries";
import { useText } from "../shell/preferences";
import { RecordRow } from "./record-row";

/** So many are drawn or skipped together. */
const PART = 50;

/** The record that has just been saved, for its motion. */
export interface SavedRecord {
  id: string;
  /** Another number for every save. */
  run: number;
}

interface RecordRowsProps {
  records: VaultRecord[];
  selectedId: string | undefined;
  saved: SavedRecord | undefined;
  /** The same function every time, or the whole list is drawn anew at every step. */
  onOpen: (id: string) => void;
}

/**
 * The rows, in parts. The browser does not draw the parts out of view, and a step of the selection
 * touches only the part where it happens. Without this a list of a thousand falls behind an arrow
 * key held down on a slow computer.
 */
export const RecordRows = memo(function RecordRows(props: RecordRowsProps) {
  const { records, selectedId, saved, onOpen } = props;
  const starts = [];
  for (let start = 0; start < records.length; start += PART) starts.push(start);
  const selected = selectedId ? records.findIndex(({ id }) => id === selectedId) : -1;
  // One row is a stop of the Tab key, and the arrows lead to the others.
  const tabStop = Math.max(selected, 0);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a ul takes only its items, and here are parts between
    <div role="list">
      {starts.map((start) => {
        const isHere = (index: number) => index >= start && index < start + PART;
        return (
          <Part
            key={start}
            records={records}
            start={start}
            selected={isHere(selected) ? selected : undefined}
            saved={saved}
            tabStop={isHere(tabStop) ? tabStop : undefined}
            onOpen={onOpen}
          />
        );
      })}
    </div>
  );
});

interface PartProps extends Pick<RecordRowsProps, "records" | "saved" | "onOpen"> {
  start: number;
  /** Positions in the whole list, if they are in this part. */
  selected: number | undefined;
  tabStop: number | undefined;
}

const Part = memo(function Part({ records, start, selected, tabStop, saved, onOpen }: PartProps) {
  const { records: text } = useText();
  const rows = records.slice(start, start + PART);
  const height = `calc(${rows.length} * max(var(--zsd-spacing-row-height), var(--control-height)))`;
  return (
    // Not around the selected row: its marker comes from outside.
    <div
      className={selected === undefined ? "[content-visibility:auto]" : undefined}
      style={{ containIntrinsicHeight: height }}
    >
      {rows.map((record, index) => (
        <RecordRow
          key={record.id}
          id={record.id ?? ""}
          type={record.type}
          name={record.name || text.unnamed}
          details={detailsOf(record, text)}
          isSelected={start + index === selected}
          isTabStop={start + index === tabStop}
          savedRun={saved && saved.id === record.id ? saved.run : undefined}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
});

/** The second line of a row: whose the record is, or else what it is. No secret is in it. */
function detailsOf(record: VaultRecord, text: Dictionary["records"]) {
  const { type, login, card, identity } = record;
  const owner = [identity?.firstName, identity?.lastName].filter(Boolean).join(" ");
  return login?.username || card?.brand || owner || text.types[type];
}
