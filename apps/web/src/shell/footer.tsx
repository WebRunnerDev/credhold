import { Link } from "@tanstack/react-router";
import { SOURCE_CODE } from "./links";
import { useText } from "./preferences";

const link =
  "flex min-h-(--control-height) items-center rounded-zsd-sm underline underline-offset-4 hover:text-foreground";

export function Footer() {
  const { shell } = useText();
  return (
    <footer className="flex gap-x-zsd-lg border-border border-t px-zsd-lg text-muted-foreground">
      <a href={SOURCE_CODE} rel="noreferrer" className={link}>
        {shell.sourceCode}
      </a>
      <Link to="/licenses" className={link}>
        {shell.licenses}
      </Link>
      <p className="ml-auto hidden items-center zsd-md:flex">{shell.compatible}</p>
    </footer>
  );
}
