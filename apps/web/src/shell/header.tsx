import { Link } from "@tanstack/react-router";
import { LanguageSwitch, ModeSwitch } from "./switches";

export function Header() {
  return (
    <header className="mx-auto flex w-full max-w-(--zsd-x-zsd-layout-guest-max) items-center gap-zsd-xs px-zsd-lg py-zsd-md zsd-md:px-zsd-section zsd-md:py-zsd-lg">
      <Link
        to="/"
        data-quiet
        className="mr-auto flex min-h-(--control-height) items-center rounded-zsd-sm font-zsd-headline-md text-zsd-headline-md"
      >
        CREDHOLD
      </Link>
      <LanguageSwitch />
      <ModeSwitch />
    </header>
  );
}
