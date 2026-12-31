import { useState } from "react";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { FailureAlert } from "../components/ui/failure-alert";
import type { SaveFailure } from "../session/failure";
import { useText } from "../shell/preferences";

interface SaveFailureAlertProps {
  id: string;
  failure: SaveFailure;
  /** Whether it was the new version that did not load, and not the save that failed. */
  isNotOpened: boolean;
  /** Whether the edited record is not there any more. */
  isGone: boolean;
  /** What a question calls the record. */
  name: string;
  isOpening: boolean;
  onOpenNewVersion: () => void;
  /** Saves what is in the form as a new record, and names what that one would go without. */
  asNew?: { leftOut: string[]; onSave: () => void } | false;
}

/** Why the record was not saved. A newer version is opened only after a warning. */
export function SaveFailureAlert(props: SaveFailureAlertProps) {
  const { id, failure, isNotOpened, isGone, name, isOpening, onOpenNewVersion } = props;
  const { asNew } = props;
  const { recordForm: text } = useText();
  const { newVersion, unsaved } = text;
  const [isAsking, setAsking] = useState(false);
  const isConflict = failure === "out-of-date" || failure === "record-gone" || isNotOpened;
  const reason = text.failures[failure];
  const label = isGone ? newVersion.refreshList : newVersion.open;
  return (
    <>
      <FailureAlert
        id={id}
        text={isNotOpened ? { ...reason, what: newVersion.failed } : reason}
        retry={!isConflict && failure !== "record-too-large" && text.saveAgain}
        actions={[
          ...(asNew ? [{ label: text.asNew.save, isBusy: isOpening, onClick: asNew.onSave }] : []),
          ...(isConflict
            ? [
                {
                  label: isOpening ? newVersion.opening : label,
                  isBusy: isOpening,
                  onClick: () => setAsking(true),
                },
              ]
            : []),
        ]}
      >
        {asNew && asNew.leftOut.length > 0 && <p>{text.asNew.leftOut(asNew.leftOut.join(", "))}</p>}
      </FailureAlert>
      {isAsking && (
        <ConfirmDialog
          title={isGone ? newVersion.titleGone : newVersion.title}
          about={newVersion.about(name)}
          stay={unsaved.stay}
          go={isGone ? newVersion.confirmGone : newVersion.confirm}
          onStay={() => setAsking(false)}
          onGo={() => {
            setAsking(false);
            onOpenNewVersion();
          }}
        />
      )}
    </>
  );
}
