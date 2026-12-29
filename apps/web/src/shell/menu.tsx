import { useLocation } from "@tanstack/react-router";
import MenuIcon from "lucide-react/icons/menu";
import X from "lucide-react/icons/x";
import { Dialog } from "radix-ui";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { Bar, Wordmark } from "./bar";
import { focusMainContent } from "./main-content";
import { Navigation } from "./navigation";
import { useText } from "./preferences";

/** The navigation below the lg breakpoint, where it has no column of its own. */
export function Menu() {
  const { shell } = useText();
  const [isOpen, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const isPageChosen = useRef(false);
  const isTriggerShown = () => Boolean(trigger.current?.getClientRects().length);

  // On a wide window the navigation is on the page, and nothing would close the menu over it.
  useEffect(() => {
    if (!isOpen) return;
    const closeWhenWide = () => {
      if (!isTriggerShown()) setOpen(false);
    };
    addEventListener("resize", closeWhenWide);
    return () => removeEventListener("resize", closeWhenWide);
  });

  const closeForPage = () => {
    isPageChosen.current = true;
    setOpen(false);
  };

  // Back and Forward change the page under the open menu.
  const pathname = useLocation({ select: (location) => location.pathname });
  const lastPathname = useRef(pathname);
  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    if (isOpen) closeForPage();
  });

  const choosePage = (event: MouseEvent) => {
    // With these keys the link opens in another tab or window, or is saved.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    closeForPage();
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <IconButton ref={trigger} label={shell.menu} className="zsd-lg:hidden">
          <Icon of={MenuIcon} />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex animate-open-from-edge flex-col overflow-y-auto bg-popover text-popover-foreground"
          onCloseAutoFocus={(event) => {
            if (isPageChosen.current || !isTriggerShown()) {
              event.preventDefault();
              focusMainContent();
            }
            isPageChosen.current = false;
          }}
        >
          <Dialog.Title className="sr-only">{shell.menu}</Dialog.Title>
          <Bar>
            <Wordmark onSelect={choosePage} />
            <Dialog.Close asChild>
              <IconButton label={shell.closeMenu}>
                <Icon of={X} />
              </IconButton>
            </Dialog.Close>
          </Bar>
          <div className="flex-1 p-zsd-sm">
            <Navigation onSelect={choosePage} />
          </div>
          <p className="zsd-md:hidden border-border border-t p-zsd-lg text-muted-foreground">
            {shell.compatible}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
