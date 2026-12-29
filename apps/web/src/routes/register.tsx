import { createFileRoute, Link } from "@tanstack/react-router";
import { Background } from "../background/background";
import { AccountCreated } from "../registration/account-created";
import { RegistrationForm } from "../registration/registration-form";
import { useRegistration } from "../registration/use-registration";
import { Headline } from "../shell/headline";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";

export const Route = createFileRoute("/register")({ component: RegistrationPage });

const LAYOUT =
  "grid gap-x-zsd-section gap-y-zsd-xl zsd-lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] zsd-lg:grid-rows-[auto_1fr]";

function RegistrationPage() {
  const { registration, access } = useText();
  const work = useRegistration();
  const { createdEmail } = work;
  if (createdEmail !== undefined) {
    const { title } = registration.created;
    return (
      <Page
        key="created"
        title={title}
        headline={<Headline lines={[title]} size="page" isResult />}
        className={LAYOUT}
      >
        <Background of="sign-up" />
        <AccountCreated email={createdEmail} />
      </Page>
    );
  }
  return (
    <Page
      key="form"
      title={registration.title}
      headline={<Headline lines={[registration.title]} size="page" />}
      className={LAYOUT}
    >
      <Background of="sign-up" />
      <div
        data-quiet
        className="grid max-w-(--zsd-x-zsd-layout-form-max) animate-appear gap-zsd-lg self-start text-muted-foreground [animation-delay:180ms]"
      >
        <p className="font-zsd-body-lg text-zsd-body-lg">{registration.allowlist}</p>
        <p className="flex flex-wrap items-center gap-x-zsd-sm">
          {registration.haveAccount}
          <Link
            to="/sign-in"
            className="flex min-h-(--control-height) items-center rounded-zsd-sm text-foreground underline underline-offset-4"
          >
            {access.signIn}
          </Link>
        </p>
      </div>
      <div className="animate-appear [animation-delay:240ms] zsd-lg:col-start-2 zsd-lg:row-span-2 zsd-lg:row-start-1">
        <RegistrationForm work={work} />
      </div>
    </Page>
  );
}
