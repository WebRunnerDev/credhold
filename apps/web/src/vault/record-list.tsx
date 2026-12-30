import type { VaultRecord } from "@credhold/crypto";
import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { TextField } from "../components/ui/text-field";
import { cn } from "../lib/class-names";
import { animate } from "../lib/motion";
import { CreateMenu } from "../record-form/create-menu";
import type { EditedType } from "../record-form/draft";
import { useText } from "../shell/preferences";
import { RecordRows, type SavedRecord } from "./record-rows";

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
  /** False if the record does not open now, because the user is asked something first. */
  onSelect: (selection: Selection) => boolean;
  /** The user has pressed a row. The same function every time. */
  onOpen: (id: string) => boolean;
  onCreate: (type: EditedType) => void;
  saved: SavedRecord | undefined;
  /** The save whose motion has not run yet. */
  unseen: SavedRecord | undefined;
  onSeen: () => void;
  ref: Ref<HTMLElement>;
  /** News that do not belong to one record. */
  notice?: ReactNode;
  className?: string;
}

const SEARCH_ID = "record-search";

export function RecordList(props: RecordListProps) {
  const { count, shown, hasOthers, unreadableCount, query, onQuery, selection, onSelect } = props;
  const { vault, records: text, recordForm } = useText();
  const isEmpty = count === 0 && !hasOthers && unreadableCount === 0;
  const scroller = useRef<HTMLDivElement>(null);
  useMovingMarker(scroller, selection);
  useScrollToResult(scroller, query.trim(), selection?.id);
  // Another object for every save, also of the same record.
  const { saved } = props;
  useLayoutEffect(() => {
    if (saved && scroller.current) {
      rowOf(scroller.current, saved.id)?.scrollIntoView({ block: "nearest" });
    }
  }, [saved]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { id: from, dataset } = event.target as HTMLElement;
    const isSearch = from === SEARCH_ID;
    if (!isSearch && !dataset.record) return;
    const index = isSearch ? -1 : indexOf(shown, dataset.record);
    if (index === 0 && event.key === "ArrowUp") {
      event.preventDefault();
      document.getElementById(SEARCH_ID)?.focus();
      return;
    }
    // Not the Enter that ends the typing of a character in some languages.
    const isEnter = isSearch && event.key === "Enter" && !event.nativeEvent.isComposing;
    const isToFirst = isEnter ? query.trim() !== "" : event.key === "ArrowDown";
    const next = isSearch ? isToFirst && 0 : after(event.key, index, shown.length);
    const id = next !== false && shown[next]?.id;
    if (!id) return;
    event.preventDefault();
    // The same as a press on the row, which on a narrow window leads to the record.
    if (!(isEnter ? props.onOpen(id) : onSelect({ id, isHeld: event.repeat }))) return;
    const row = scroller.current && rowOf(scroller.current, id);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };

  return (
    <section
      ref={props.ref}
      aria-label={text.list}
      onAnimationEnd={props.onSeen}
      onKeyDown={onKeyDown}
      className={cn("isolate flex min-h-0 flex-col", props.className)}
    >
      <div className="grid gap-zsd-lg border-border border-b p-zsd-lg">
        <div className="flex min-h-(--control-height) items-center justify-between gap-zsd-sm">
          <h1 className="wrap-anywhere min-w-0 font-zsd-headline-lg text-zsd-headline-lg">
            {vault.allRecords}
          </h1>
          {!isEmpty && <CreateMenu label={recordForm.create} onCreate={props.onCreate} />}
        </div>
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
        {props.notice}
        {unreadableCount > 0 && <Unreadable count={unreadableCount} isAlone={count === 0} />}
        {count === 0 && hasOthers && <Message {...text.elsewhere} />}
        {isEmpty && (
          <Message {...vault.empty}>
            <CreateMenu label={recordForm.createFirst} onCreate={props.onCreate} />
          </Message>
        )}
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
        <RecordRows
          records={shown}
          selectedId={selection?.id}
          saved={props.unseen}
          onOpen={props.onOpen}
        />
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

/** A search shows its first match, and the whole list again shows the selected row. */
function useScrollToResult(
  scroller: RefObject<HTMLElement | null>,
  query: string,
  selectedId: string | undefined,
) {
  const shownQuery = useRef(query);
  useLayoutEffect(() => {
    if (shownQuery.current === query || !scroller.current) return;
    shownQuery.current = query;
    scroller.current.scrollTop = 0;
    const row = !query && selectedId && rowOf(scroller.current, selectedId);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [scroller, query, selectedId]);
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

interface UnreadableProps {
  count: number;
  /** Whether there are no rows below, and this is all that explains it. */
  isAlone: boolean;
}

function Unreadable({ count, isAlone }: UnreadableProps) {
  const { unreadable } = useText().records;
  const title = unreadable.title(count);
  return (
    <Alert variant="warning">
      {isAlone ? (
        <>
          <h2 className="font-zsd-label-md text-zsd-label-md">{title}</h2>
          <p>{unreadable.next}</p>
        </>
      ) : (
        <details>
          <summary className="cursor-pointer font-zsd-label-md text-zsd-label-md">{title}</summary>
          <p className="pt-zsd-sm">{unreadable.next}</p>
        </details>
      )}
    </Alert>
  );
}
