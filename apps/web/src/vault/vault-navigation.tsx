import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import Layers from "lucide-react/icons/layers";
import Lock from "lucide-react/icons/lock";
import LogOut from "lucide-react/icons/log-out";
import type { ReactNode } from "react";
import { Icon } from "../components/ui/icon";
import { cn } from "../lib/class-names";
import { getAccess } from "../session/access";
import { useText } from "../shell/preferences";
import { LanguageSwitch, ModeSwitch } from "../shell/switches";

const ITEM =
  "relative flex min-h-(--control-height) w-full cursor-pointer items-center gap-zsd-sm px-zsd-lg py-zsd-xs text-left font-zsd-label-md text-muted-foreground text-zsd-label-md -outline-offset-2 transition-[background-color] hover:bg-muted hover:text-foreground";

interface VaultNavigationProps {
  email: string;
  /** Of all the records. */
  count: number;
  /** At the top, beside the wordmark. */
  action?: ReactNode;
  /** The user has followed a link, which may lead to the page that is already there. */
  onNavigate?: () => void;
  onSignOut: () => void;
  className?: string;
}

export function VaultNavigation({
  email,
  count,
  action,
  onNavigate,
  onSignOut,
  className,
}: VaultNavigationProps) {
  const { vault, access: text } = useText();
  return (
    <div className={cn("flex flex-col gap-zsd-lg overflow-y-auto bg-background", className)}>
      <div className="flex min-h-(--control-height) items-center justify-between px-zsd-lg pt-zsd-md">
        <Wordmark />
        {action}
      </div>
      <nav aria-label={vault.sections}>
        <ul>
          <li>
            <Link
              to="/vault"
              onClick={onNavigate}
              className={cn(
                ITEM,
                "aria-[current=page]:bg-muted aria-[current=page]:text-foreground aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-0 aria-[current=page]:before:left-0 aria-[current=page]:before:w-zsd-xs aria-[current=page]:before:bg-ring",
              )}
            >
              <Icon of={Layers} />
              <span className="wrap-anywhere min-w-0 flex-1">{vault.allRecords}</span>
              <span className="font-zsd-data-md text-zsd-data-md">{count}</span>
            </Link>
          </li>
        </ul>
      </nav>
      <div className="mt-auto grid border-border border-t py-zsd-sm">
        <p className="wrap-anywhere px-zsd-lg py-zsd-xs text-muted-foreground">{email}</p>
        <Action icon={Lock} onClick={() => getAccess().lock()}>
          {text.lock}
        </Action>
        <Action icon={LogOut} onClick={onSignOut}>
          {text.signOut}
        </Action>
        {/* They move to the settings once there are any. */}
        <div className="flex px-zsd-sm">
          <LanguageSwitch />
          <ModeSwitch />
        </div>
      </div>
    </div>
  );
}

/** Not a link here: the home page is for guests. */
export const Wordmark = () => <p className="font-zsd-headline-md text-zsd-headline-md">CREDHOLD</p>;

interface ActionProps {
  icon: LucideIcon;
  onClick: () => void;
  children: string;
}

const Action = ({ icon, onClick, children }: ActionProps) => (
  <button type="button" onClick={onClick} className={ITEM}>
    <Icon of={icon} />
    <span className="wrap-anywhere min-w-0">{children}</span>
  </button>
);
