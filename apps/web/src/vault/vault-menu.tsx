import MenuIcon from "lucide-react/icons/menu";
import X from "lucide-react/icons/x";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { useText } from "../shell/preferences";
import { VaultNavigation, Wordmark } from "./vault-navigation";

interface VaultMenuProps {
  email: string;
  count: number;
  onSignOut: () => void;
}

/** The bar with the navigation in a menu, below the lg breakpoint. */
export function VaultMenu({ email, count, onSignOut }: VaultMenuProps) {
  const { vault } = useText();
  const [isOpen, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  // On a wide window the navigation is on the page, and nothing would close the menu over it.
  useEffect(() => {
    if (!isOpen) return;
    const closeWhenWide = () => {
      if (!trigger.current?.getClientRects().length) setOpen(false);
    };
    addEventListener("resize", closeWhenWide);
    return () => removeEventListener("resize", closeWhenWide);
  }, [isOpen]);

  return (
    <header className="flex items-center justify-between border-border border-b px-zsd-lg py-zsd-xs zsd-lg:hidden">
      <Wordmark />
      <Dialog.Root open={isOpen} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>
          <IconButton ref={trigger} label={vault.menu}>
            <Icon of={MenuIcon} />
          </IconButton>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex animate-open-layer"
          >
            <Dialog.Title className="sr-only">{vault.menu}</Dialog.Title>
            <VaultNavigation
              email={email}
              count={count}
              className="w-full"
              onNavigate={() => setOpen(false)}
              onSignOut={() => {
                // It may ask something first, and that is not over the menu.
                setOpen(false);
                onSignOut();
              }}
              action={
                <Dialog.Close asChild>
                  <IconButton label={vault.closeMenu}>
                    <Icon of={X} />
                  </IconButton>
                </Dialog.Close>
              }
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </header>
  );
}
