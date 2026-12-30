import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Alert } from "../components/ui/alert";
import { useAccess } from "../session/access";
import { AccessPage, OpeningPage } from "../session/access-page";
import { SignInForm } from "../session/sign-in-form";
import { useText } from "../shell/preferences";

export const Route = createFileRoute("/sign-in")({ component: SignInPage });

/** The page of the server has the form too: most of those who come here are signed out. */
function SignInPage() {
  const { access: text } = useText();
  const state = useAccess();
  const navigate = useNavigate();
  const isSignedIn = state.status === "locked" || state.status === "unlocked";
  useEffect(() => {
    if (isSignedIn) navigate({ to: "/vault", replace: true });
  }, [isSignedIn, navigate]);

  if (isSignedIn) return <OpeningPage />;
  const hasDraft = state.status === "signed-out" && state.hasDraft;
  const notice = state.status === "signed-out" ? state.notice : undefined;
  return (
    <AccessPage
      title={text.signInTitle}
      about={
        <p className="flex flex-wrap items-center gap-x-zsd-sm text-muted-foreground">
          {text.noAccount}
          <Link
            to="/register"
            className="flex min-h-(--control-height) items-center rounded-zsd-sm text-foreground underline underline-offset-4"
          >
            {text.createAccount}
          </Link>
        </p>
      }
    >
      {(notice || hasDraft) && (
        <Alert variant="warning" role="alert" className="max-w-(--zsd-x-zsd-layout-form-max)">
          {notice && (
            <p>
              <strong className="font-zsd-label-md">{text.notices[notice].what}</strong>{" "}
              {text.notices[notice].next}
            </p>
          )}
          {hasDraft && <p>{text.draft}</p>}
        </Alert>
      )}
      <SignInForm email={state.status === "signed-out" ? state.email : undefined} />
    </AccessPage>
  );
}
