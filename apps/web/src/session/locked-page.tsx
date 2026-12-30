import { Button } from "../components/ui/button";
import { useText } from "../shell/preferences";
import { getAccess } from "./access";
import { AccessPage } from "./access-page";
import type { AccessState } from "./access-state";
import { UnlockForm } from "./unlock-form";

type LockedPageProps = Omit<Extract<AccessState, { status: "locked" }>, "status">;

/** Somebody is signed in, and only the master password is missing. */
export function LockedPage({ email, notice, failure, hasDraft }: LockedPageProps) {
  const { access: text } = useText();
  const { locked } = text;
  return (
    <AccessPage
      title={locked.title}
      headline={locked.headline}
      about={
        <>
          {notice === "idle" && <p>{locked.idle}</p>}
          {hasDraft && <p>{locked.draft}</p>}
          <p className="wrap-anywhere min-w-0">
            <span className="text-muted-foreground">{locked.account}</span> {email}
          </p>
        </>
      }
    >
      {/* Of another account, if another tab has signed in to it: then nothing typed here stays. */}
      <UnlockForm key={email} email={email} failure={failure} />
      <div className="grid justify-items-start gap-zsd-sm">
        <p className="text-muted-foreground">{locked.otherAccount}</p>
        <Button variant="secondary" onClick={() => getAccess().signOut()}>
          {text.signOut}
        </Button>
      </div>
    </AccessPage>
  );
}
