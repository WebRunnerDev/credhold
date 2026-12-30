import type { VaultRecord } from "@credhold/crypto";
import { memo } from "react";
import { Icon } from "../components/ui/icon";
import { TYPE_ICONS } from "./record-types";

interface RecordRowProps {
  id: string;
  type: VaultRecord["type"];
  name: string;
  details: string;
  isSelected: boolean;
  /** One row of the list is a stop of the Tab key. The arrows lead to the others. */
  isTabStop: boolean;
  /** The same function every time, or all the rows are drawn anew at every step. */
  onOpen: (id: string) => void;
}

export const RecordRow = memo(function RecordRow(props: RecordRowProps) {
  const { id, type, name, details, isSelected, isTabStop, onOpen } = props;
  return (
    <li>
      <button
        type="button"
        data-record={id}
        title={name}
        tabIndex={isTabStop ? 0 : -1}
        aria-current={isSelected || undefined}
        onClick={() => onOpen(id)}
        className="relative flex min-h-zsd-row-height w-full cursor-pointer items-center gap-zsd-md px-zsd-lg text-left font-zsd-label-md text-zsd-label-md -outline-offset-2 transition-[background-color] hover:bg-muted aria-current:bg-muted max-zsd-md:min-h-zsd-control-height-touch pointer-coarse:min-h-zsd-control-height-touch"
      >
        {isSelected && (
          <span data-marker className="absolute inset-y-0 left-0 z-10 w-zsd-xs bg-ring" />
        )}
        <Icon of={TYPE_ICONS[type]} className="text-muted-foreground" />
        <span className="grid min-w-0 flex-1">
          <span className="truncate">{name}</span>
          <span className="truncate text-muted-foreground">{details}</span>
        </span>
      </button>
    </li>
  );
});
