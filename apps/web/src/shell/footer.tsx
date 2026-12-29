import { Link } from "@tanstack/react-router";
import { SOURCE_CODE } from "./links";
import { useText } from "./preferences";

const link =
  "flex min-h-(--control-height) items-center rounded-zsd-sm underline underline-offset-4 hover:text-foreground";

export function Footer() {
  const { shell } = useText();
  return (
    <footer className="mx-auto flex w-full max-w-(--zsd-x-zsd-layout-guest-max) flex-wrap items-center gap-x-zsd-xl px-zsd-lg py-zsd-md text-muted-foreground zsd-md:px-zsd-section">
      <a href={SOURCE_CODE} rel="noreferrer" data-quiet className={link}>
        {shell.sourceCode}
      </a>
      <Link to="/licenses" data-quiet className={link}>
        {shell.licenses}
      </Link>
      <p data-quiet className="zsd-md:ml-auto">
        {shell.compatible}
      </p>
    </footer>
  );
}
