import Plus from "lucide-react/icons/plus";
import { DropdownMenu } from "radix-ui";
import { useRef } from "react";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { useText } from "../shell/preferences";
import { TYPE_ICONS } from "../vault/record-types";
import type { EditedType } from "./draft";

const TYPES: EditedType[] = [1, 2];

interface CreateMenuProps {
  label: string;
  onCreate: (type: EditedType) => void;
}

/** Asks what to create. */
export function CreateMenu({ label, onCreate }: CreateMenuProps) {
  const { records } = useText();
  const hasChosen = useRef(false);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="secondary">
          <Icon of={Plus} />
          {label}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={16}
          // The form takes the focus, or the question about the one that is open.
          onCloseAutoFocus={(event) => {
            if (hasChosen.current) event.preventDefault();
            hasChosen.current = false;
          }}
          className="z-50 min-w-(--radix-dropdown-menu-trigger-width) animate-open-layer rounded-zsd-sm border border-input bg-popover text-popover-foreground"
        >
          {TYPES.map((type) => (
            <DropdownMenu.Item
              key={type}
              onSelect={() => {
                hasChosen.current = true;
                onCreate(type);
              }}
              className="flex min-h-(--control-height) cursor-pointer items-center gap-zsd-sm px-zsd-md py-zsd-xs font-zsd-label-md text-zsd-label-md -outline-offset-2 transition-[background-color] data-highlighted:bg-muted"
            >
              <Icon of={TYPE_ICONS[type]} className="text-muted-foreground" />
              {records.types[type]}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
