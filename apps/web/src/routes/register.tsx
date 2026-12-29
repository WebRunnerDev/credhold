import { createFileRoute } from "@tanstack/react-router";
import { AccountCreated } from "../registration/account-created";
import { RegistrationForm } from "../registration/registration-form";
import { useRegistration } from "../registration/use-registration";
import { Page } from "../shell/page";
import { useText } from "../shell/preferences";

export const Route = createFileRoute("/register")({ component: RegistrationPage });

function RegistrationPage() {
  const { registration } = useText();
  const work = useRegistration();
  const { createdEmail } = work;
  if (createdEmail !== undefined) {
    return (
      <Page title={registration.created.title}>
        <AccountCreated email={createdEmail} />
      </Page>
    );
  }
  return (
    <Page title={registration.title}>
      <RegistrationForm work={work} />
    </Page>
  );
}
