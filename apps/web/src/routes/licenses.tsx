import { createFileRoute } from "@tanstack/react-router";
import { LICENSE_TEXT } from "../shell/links";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";

export const Route = createFileRoute("/licenses")({ component: LicensesPage });

function LicensesPage() {
  const { licenses } = useText().pages;
  return (
    <Page title={licenses.title}>
      <div className="grid justify-items-start gap-zsd-sm">
        <p>{licenses.credhold}</p>
        <a
          href={LICENSE_TEXT}
          rel="noreferrer"
          className="flex min-h-(--control-height) items-center rounded-zsd-sm underline underline-offset-4"
        >
          {licenses.licenseText}
        </a>
      </div>
      <p className="text-muted-foreground">{licenses.others}</p>
    </Page>
  );
}
