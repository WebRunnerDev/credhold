import type { Folder, VaultRecord } from "@credhold/crypto";
import ArrowLeft from "lucide-react/icons/arrow-left";
import { type RefObject, useLayoutEffect, useRef } from "react";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { formatTime } from "../lib/format-time";
import { animate } from "../lib/motion";
import { usePreferences, useText } from "../shell/preferences";
import { ConfirmForm } from "./confirm-form";
import { FieldRow } from "./record-field";
import { fieldsOf } from "./record-fields";
import { isEditedHere } from "./record-types";
import { useCopy } from "./use-copy";

interface RecordViewProps {
  record: VaultRecord;
  folders: Folder[];
  /** Whether the user has confirmed the master password since the vault was opened. */
  isConfirmed: boolean;
  onConfirmed: () => void;
  /** Leads back to the list where only one of the two is on the screen. */
  onBack: () => void;
  /** Without motion, while the user runs through the list. */
  isStill: boolean;
}

/** The name of a field, as in the rows above. */
const TERM = "font-zsd-label-md text-muted-foreground text-zsd-label-md";

/** One record. Give it a key: what is revealed in one must not stay revealed in the next. */
export function RecordView({ record, onBack, ...props }: RecordViewProps) {
  const { records: text } = useText();
  const { isConfirmed, onConfirmed } = props;
  return (
    <article className="grid max-w-(--zsd-x-zsd-layout-record-form-max) gap-zsd-xl">
      <Button variant="secondary" onClick={onBack} className="justify-self-start zsd-md:hidden">
        <Icon of={ArrowLeft} />
        {text.back}
      </Button>
      <header className="grid justify-items-start gap-zsd-sm">
        <p className="border border-border bg-muted p-zsd-xs font-zsd-label-mono text-muted-foreground text-zsd-label-mono uppercase">
          {text.types[record.type]}
        </p>
        <h2 className="wrap-anywhere min-w-0 font-zsd-headline-md text-zsd-headline-md">
          {record.name || text.unnamed}
        </h2>
      </header>
      {record.reprompt && !isConfirmed ? (
        <ConfirmForm onConfirmed={onConfirmed} />
      ) : (
        <Content record={record} {...props} />
      )}
    </article>
  );
}

function Content({
  record,
  folders,
  isStill,
}: Pick<RecordViewProps, "record" | "folders" | "isStill">) {
  const { records: text } = useText();
  const { language } = usePreferences();
  const { copy, result } = useCopy();
  const element = useRef<HTMLDivElement>(null);
  useSequence(element, isStill);
  const folder = folders.find(({ id }) => id === record.folderId);
  return (
    <div ref={element} className="grid gap-zsd-xl">
      <dl className="grid gap-zsd-lg empty:hidden">
        {fieldsOf(record, text).map((field) => (
          <FieldRow
            key={field.id}
            field={field}
            result={result?.id === field.id ? result : undefined}
            onCopy={copy}
          />
        ))}
      </dl>
      {!isEditedHere(record.type) && (
        <p data-step className="border border-border p-zsd-md text-muted-foreground">
          {text.readOnly}
        </p>
      )}
      <dl
        data-step
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-zsd-xl gap-y-zsd-xs border-border border-t pt-zsd-lg"
      >
        {/* A folder that is there and cannot be read is not the same as none. */}
        {(folder || !record.folderId) && (
          <>
            <dt className={TERM}>{text.folder}</dt>
            <dd className="wrap-anywhere">{folder?.name ?? text.noFolder}</dd>
          </>
        )}
        {record.revisionDate && (
          <>
            <dt className={TERM}>{text.changed}</dt>
            <dd className="font-zsd-data-md text-zsd-data-md">
              <time dateTime={record.revisionDate}>
                {formatTime(record.revisionDate, language)}
              </time>
            </dd>
          </>
        )}
      </dl>
      <p role="status" className="sr-only">
        {/* Another element for every attempt, or the same result again would not be announced. */}
        {result && (
          <span key={result.attempt}>
            {(result.isCopied ? text.copiedField : text.notCopied)(result.label)}
          </span>
        )}
      </p>
    </div>
  );
}

/** The parts of a record appear one after another, those that are on the screen. */
function useSequence(element: RefObject<HTMLElement | null>, isStill: boolean) {
  useLayoutEffect(() => {
    if (isStill) return;
    const parts = [...(element.current?.querySelectorAll("[data-step]") ?? [])];
    const inView = parts.filter((part) => part.getBoundingClientRect().top < innerHeight);
    for (const [step, part] of inView.entries()) {
      animate(part, [{ transform: "translateX(12px)", opacity: 0 }, {}], "base", step);
    }
  }, []);
}
