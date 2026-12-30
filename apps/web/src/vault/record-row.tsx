import type { VaultRecord } from "@credhold/crypto";
import { memo } from "react";
import { Icon } from "../components/ui/icon";
import { cn } from "../lib/class-names";
import { TYPE_ICONS } from "./record-types";

interface RecordRowProps {
  id: string;
  type: VaultRecord["type"];
  name: string;
  details: string;
  isSelected: boolean;
  /** Another number after every save of this record, and none before the first. */
  savedRun: number | undefined;
  /** One row of the list is a stop of the Tab key. The arrows lead to the others. */
  isTabStop: boolean;
  /** The same function every time, or all the rows are drawn anew at every step. */
  onOpen: (id: string) => void;
}

export const RecordRow = memo(function RecordRow(props: RecordRowProps) {
  const { id, type, name, details, isSelected, isTabStop, savedRun, onOpen } = props;
  return (
    // biome-ignore lint/a11y/useSemanticElements: an li has to be right inside of its ul, and there is a part of the list between them
    <div role="listitem">
      <button
        type="button"
        data-record={id}
        title={name}
        tabIndex={isTabStop ? 0 : -1}
        aria-current={isSelected || undefined}
        onClick={() => onOpen(id)}
        className="relative flex min-h-[max(var(--zsd-spacing-row-height),var(--control-height))] w-full cursor-pointer items-center gap-zsd-md px-zsd-lg text-left font-zsd-label-md text-zsd-label-md -outline-offset-2 transition-[background-color] hover:bg-muted aria-current:bg-muted"
      >
        {isSelected && (
          <span data-marker className="absolute inset-y-0 left-0 z-10 w-zsd-xs bg-ring" />
        )}
        {savedRun !== undefined && (
          <span
            key={savedRun}
            aria-hidden
            className="pointer-events-none absolute inset-0 z-20 animate-plate-result bg-primary [clip-path:inset(0_0_0_100%)]"
          />
        )}
        <Icon of={TYPE_ICONS[type]} className="text-muted-foreground" />
        <span
          key={`text-${savedRun}`}
          className={cn("grid min-w-0 flex-1", savedRun !== undefined && "animate-uncover-result")}
        >
          <span className="truncate">{name}</span>
          {/* The weight of body-md alone: with its line height the two lines do not fit the row. */}
          <span className="truncate text-muted-foreground [font-weight:var(--zsd-typography-body-md-font-weight)]">
            {details}
          </span>
        </span>
      </button>
    </div>
  );
});
