import { Link, type LinkProps, useLocation } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import House from "lucide-react/icons/house";
import Scale from "lucide-react/icons/scale";
import UserPlus from "lucide-react/icons/user-plus";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import { Icon } from "../components/ui/icon";
import type { Dictionary } from "../i18n/dictionaries";
import { animate } from "../lib/motion";
import { useText } from "./preferences";

interface Item {
  to: LinkProps["to"];
  icon: LucideIcon;
  label: (text: Dictionary) => string;
}

const ITEMS: Item[] = [
  { to: "/", icon: House, label: ({ pages }) => pages.home.title },
  { to: "/register", icon: UserPlus, label: ({ registration }) => registration.title },
  { to: "/licenses", icon: Scale, label: ({ pages }) => pages.licenses.title },
];

export function Navigation({ onSelect }: { onSelect?: (event: MouseEvent) => void }) {
  const text = useText();
  const nav = useMovingFill();
  return (
    // The offsets of the items are counted from here.
    <nav ref={nav} aria-label={text.shell.sections} className="relative">
      <ul className="grid gap-zsd-xs">
        {ITEMS.map(({ to, icon, label }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: to === "/" }}
              onClick={onSelect}
              className="group relative isolate flex min-h-(--control-height) items-center gap-zsd-sm rounded-zsd-sm px-zsd-md py-zsd-xs font-zsd-label-md text-muted-foreground text-zsd-label-md -outline-offset-2 transition-[background-color] hover:bg-muted hover:text-foreground aria-[current=page]:bg-transparent aria-[current=page]:text-primary-foreground aria-[current=page]:outline-primary-foreground aria-[current=page]:-outline-offset-4"
            >
              <span
                data-fill
                className="absolute inset-0 -z-10 hidden rounded-zsd-sm border border-primary-foreground bg-primary group-aria-[current=page]:block"
              />
              <Icon of={icon} />
              <span className="wrap-anywhere min-w-0">{label(text)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Each item has its own fill. The one that appears starts from where the last one was seen. */
function useMovingFill() {
  const nav = useRef<HTMLElement>(null);
  const last = useRef<{ top: number; from: number; motion: Animation | null } | null>(null);
  const pathname = useLocation({ select: (location) => location.pathname });

  useLayoutEffect(() => {
    const item = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    const fill = item?.querySelector("[data-fill]");
    if (!item || !fill) {
      last.current = null;
      return;
    }
    const top = item.offsetTop;
    const before = last.current;
    if (before?.top === top) return;
    const left = 1 - (before?.motion?.effect?.getComputedTiming().progress ?? 1);
    const from = before ? before.top + (before.from - before.top) * left : top;
    before?.motion?.cancel();
    const motion = before
      ? animate(
          fill,
          [{ transform: `translateY(${from - top}px)` }, { transform: "translateY(0px)" }],
          "base",
        )
      : null;
    last.current = { top, from, motion };
  }, [pathname]);

  return nav;
}
