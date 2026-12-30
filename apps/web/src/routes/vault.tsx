import { createFileRoute, type ErrorComponentProps, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAccess } from "../session/access";
import { OpeningPage } from "../session/access-page";
import { LockedPage } from "../session/locked-page";
import { GuestFrame } from "../shell/guest-frame";
import { FailedPage, PendingPage } from "../shell/page-states";
import { useText } from "../shell/preferences";
import { OpenVault } from "../vault/open-vault";

export const Route = createFileRoute("/vault")({
  staticData: { hasOwnFrame: true },
  component: VaultPage,
  errorComponent: (props: ErrorComponentProps) => (
    <GuestFrame>
      <FailedPage {...props} />
    </GuestFrame>
  ),
  pendingComponent: () => (
    <GuestFrame>
      <PendingPage />
    </GuestFrame>
  ),
});

/** The vault, or the unlock in its place, so that the address stays the same after a lock. */
function VaultPage() {
  const text = useText();
  const state = useAccess();
  const { status } = state;
  const navigate = useNavigate();
  useEffect(() => {
    if (status === "signed-out") navigate({ to: "/sign-in", replace: true });
  }, [status, navigate]);

  const news = { unlocked: text.vault.opened, locked: text.access.locked.title };
  return (
    <>
      {status === "unlocked" ? (
        <OpenVault email={state.email} vault={state.vault} savingIds={state.savingIds} />
      ) : (
        <GuestFrame>{status === "locked" ? <LockedPage {...state} /> : <OpeningPage />}</GuestFrame>
      )}
      <p aria-live="polite" className="sr-only">
        {(status === "unlocked" || status === "locked") && news[status]}
      </p>
    </>
  );
}
