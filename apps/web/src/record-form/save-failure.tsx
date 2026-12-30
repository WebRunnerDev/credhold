import { useState } from "react";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { FailureAlert } from "../components/ui/failure-alert";
import type { SaveFailure } from "../session/failure";
import { useText } from "../shell/preferences";

interface SaveFailureAlertProps {
  id: string;
  failure: SaveFailure | "not-opened";
  /** Whether the edited record is not there any more. */
  isGone: boolean;
  isOpening: boolean;
  onOpenNewVersion: () => void;
}

/** Why the record was not saved. A newer version is opened only after a warning. */
export function SaveFailureAlert(props: SaveFailureAlertProps) {
  const { id, failure, isGone, isOpening, onOpenNewVersion } = props;
  const { recordForm: text } = useText();
  const { newVersion, unsaved } = text;
  const [isAsking, setAsking] = useState(false);
  const isConflict =
    failure === "out-of-date" || failure === "record-gone" || failure === "not-opened";
  const label = isGone ? newVersion.refreshList : newVersion.open;
  return (
    <>
      <FailureAlert
        id={id}
        text={failure === "not-opened" ? newVersion.failed : text.failures[failure]}
        retry={!isConflict && failure !== "record-too-large" && text.saveAgain}
        action={
          isConflict
            ? { label: isOpening ? newVersion.opening : label, onClick: () => setAsking(true) }
            : undefined
        }
      />
      {isAsking && (
        <ConfirmDialog
          title={isGone ? newVersion.titleGone : newVersion.title}
          about={newVersion.about}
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
