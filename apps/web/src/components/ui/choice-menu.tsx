import type { LucideIcon } from "lucide-react";
import Plus from "lucide-react/icons/plus";
import { DropdownMenu } from "radix-ui";
import { useRef } from "react";
import { Button } from "./button";
import { Icon } from "./icon";

interface ChoiceMenuProps<Choice> {
  /** Of the button that opens it. */
  id?: string;
  label: string;
  choices: { value: Choice; label: string; icon: LucideIcon }[];
  align: "start" | "end";
  disabled?: boolean;
  /** Moves the focus: the button does not get it back. */
  onChoose: (choice: Choice) => void;
}

/** A button that adds something, after asking what. */
export function ChoiceMenu<Choice extends number>(props: ChoiceMenuProps<Choice>) {
  const { id, label, choices, align, disabled, onChoose } = props;
  const hasChosen = useRef(false);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button id={id} variant="secondary" disabled={disabled} className="justify-self-start">
          <Icon of={Plus} />
          {label}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={16}
          onCloseAutoFocus={(event) => {
            if (hasChosen.current) event.preventDefault();
            hasChosen.current = false;
          }}
          className="z-50 min-w-(--radix-dropdown-menu-trigger-width) animate-open-layer rounded-zsd-sm border border-input bg-popover text-popover-foreground"
        >
          {choices.map(({ value, label, icon }) => (
            <DropdownMenu.Item
              key={value}
              onSelect={() => {
                hasChosen.current = true;
                onChoose(value);
              }}
              className="flex min-h-(--control-height) cursor-pointer items-center gap-zsd-sm px-zsd-md py-zsd-xs font-zsd-label-md text-zsd-label-md -outline-offset-2 transition-[background-color] data-highlighted:bg-muted"
            >
              <Icon of={icon} className="text-muted-foreground" />
              {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
