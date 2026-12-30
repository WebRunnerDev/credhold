import type { VaultRecord } from "@credhold/crypto";
import { type KeyboardEvent, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { TextField } from "../components/ui/text-field";
import type { Dictionary } from "../i18n/dictionaries";
import { cn } from "../lib/class-names";
import { animate } from "../lib/motion";
import { useText } from "../shell/preferences";
import { RecordRow } from "./record-row";

/** Which record is open, and whether the user got to it by holding an arrow key down. */
export interface Selection {
  id: string;
  isHeld: boolean;
}

interface RecordListProps {
  /** All of the list, without the search. */
  count: number;
  /** Those that match the search. */
  shown: VaultRecord[];
  /** Whether there are records in the trash or in the archive. */
  hasOthers: boolean;
  unreadableCount: number;
  query: string;
  onQuery: (query: string) => void;
  selection: Selection | undefined;
  onSelect: (selection: Selection) => void;
  /** The user has pressed a row. The same function every time. */
  onOpen: (id: string) => void;
  className?: string;
}

const SEARCH_ID = "record-search";

export function RecordList(props: RecordListProps) {
  const { count, shown, hasOthers, unreadableCount, query, onQuery, selection, onSelect } = props;
  const { vault, records: text } = useText();
  const scroller = useRef<HTMLDivElement>(null);
  useMovingMarker(scroller, selection);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { id: from, dataset } = event.target as HTMLElement;
    const isSearch = from === SEARCH_ID;
    if (!isSearch && !dataset.record) return;
    const next = isSearch
      ? event.key === "ArrowDown" && 0
      : after(event.key, indexOf(shown, dataset.record), shown.length);
    const id = next !== false && shown[next]?.id;
    if (!id) return;
    event.preventDefault();
    onSelect({ id, isHeld: event.repeat });
    const row = scroller.current && rowOf(scroller.current, id);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };

  const isSelectedShown = indexOf(shown, selection?.id) >= 0;
  return (
    <section
      aria-label={text.list}
      onKeyDown={onKeyDown}
      className={cn("isolate flex min-h-0 flex-col", props.className)}
    >
      <div className="grid gap-zsd-lg border-border border-b p-zsd-lg">
        <h1 className="font-zsd-headline-lg text-zsd-headline-lg">{vault.allRecords}</h1>
        {count > 0 && (
          <TextField
            id={SEARCH_ID}
            type="search"
            label={text.search}
            value={query}
            onChange={({ target }) => onQuery(target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        )}
        <p role="status" className="sr-only">
          {query.trim() && text.found(shown.length)}
        </p>
      </div>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
        {unreadableCount > 0 && <Unreadable count={unreadableCount} />}
        {count === 0 && hasOthers && <Message {...text.elsewhere} />}
        {count === 0 && !hasOthers && unreadableCount === 0 && <Message {...vault.empty} />}
        {count > 0 && shown.length === 0 && (
          <Message title={text.noMatch.title(query.trim())} next={text.noMatch.next}>
            <Button
              variant="secondary"
              onClick={() => {
                onQuery("");
                document.getElementById(SEARCH_ID)?.focus();
              }}
            >
              {text.noMatch.clear}
            </Button>
          </Message>
        )}
        <ul>
          {shown.map((record, index) => (
            <RecordRow
              key={record.id}
              id={record.id ?? ""}
              type={record.type}
              name={record.name || text.unnamed}
              details={detailsOf(record, text)}
              isSelected={record.id === selection?.id}
              isTabStop={isSelectedShown ? record.id === selection?.id : index === 0}
              onOpen={props.onOpen}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

const indexOf = (records: VaultRecord[], id: string | undefined) =>
  id ? records.findIndex((record) => record.id === id) : -1;

/** Where a key leads from this row, or false if it is not one that moves. */
function after(key: string, index: number, count: number) {
  if (key === "ArrowDown") return Math.min(index + 1, count - 1);
  if (key === "ArrowUp") return Math.max(index - 1, 0);
  if (key === "Home") return 0;
  return key === "End" && count - 1;
}

/** The second line of a row: whose the record is, or else what it is. No secret is in it. */
function detailsOf(record: VaultRecord, text: Dictionary["records"]) {
  const { type, login, card, identity } = record;
  const owner = [identity?.firstName, identity?.lastName].filter(Boolean).join(" ");
  return login?.username || card?.brand || owner || text.types[type];
}

/** The marker of the selected row moves to it from the one before, if both are in view. */
function useMovingMarker(
  scroller: RefObject<HTMLElement | null>,
  selection: Selection | undefined,
) {
  const previousId = useRef<string>(undefined);
  useLayoutEffect(() => {
    const before = previousId.current;
    previousId.current = selection?.id;
    // While a key is held down nothing is measured or moved, so that the selection keeps up.
    if (!selection || selection.isHeld || !before || before === selection.id) return;
    const row = scroller.current && rowOf(scroller.current, selection.id);
    const rowBefore = scroller.current && rowOf(scroller.current, before);
    const marker = row?.querySelector("[data-marker]");
    if (!row || !rowBefore || !marker) return;
    const distance = rowBefore.getBoundingClientRect().top - row.getBoundingClientRect().top;
    if (Math.abs(distance) > (scroller.current?.clientHeight ?? 0)) return;
    animate(marker, [{ transform: `translateY(${distance}px)` }, { transform: "none" }], "fast");
  }, [scroller, selection]);
}

const rowOf = (scroller: HTMLElement, id: string) =>
  scroller.querySelector<HTMLElement>(`[data-record="${CSS.escape(id)}"]`);

interface MessageProps {
  title: string;
  next: string;
  children?: ReactNode;
}

/** In place of the rows: why there are none, and what to do. */
const Message = ({ title, next, children }: MessageProps) => (
  <div className="grid justify-items-start gap-zsd-md p-zsd-lg">
    <h2 className="wrap-anywhere min-w-0 font-zsd-headline-md text-zsd-headline-md">{title}</h2>
    <p className="text-muted-foreground">{next}</p>
    {children}
  </div>
);

function Unreadable({ count }: { count: number }) {
  const { unreadable } = useText().records;
  return (
    <Alert variant="warning">
      <details>
        <summary className="cursor-pointer font-zsd-label-md text-zsd-label-md">
          {unreadable.title(count)}
        </summary>
        <p className="pt-zsd-sm">{unreadable.next}</p>
      </details>
    </Alert>
  );
}
