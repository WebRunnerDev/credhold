import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./dialog";

interface ConfirmDialogProps {
  title: string;
  /** What will be lost. */
  about: string;
  /** The safe action, which has the focus at first. */
  stay: string;
  go: string;
  onStay: () => void;
  onGo: () => void;
  /** Puts the focus where the user goes on. Without it the focus returns to where it was. */
  onClosed?: () => void;
}

/** Asks before something is lost. It is open as long as it is on the page. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { title, about, stay, go, onStay, onGo, onClosed } = props;
  const onCloseAutoFocus = (event: Event) => {
    if (!onClosed) return;
    event.preventDefault();
    onClosed();
  };
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onStay()}>
      <DialogContent role="alertdialog" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{about}</DialogDescription>
        <DialogFooter>
          <Button variant="secondary" onClick={onStay}>
            {stay}
          </Button>
          <Button variant="destructive" onClick={onGo}>
            {go}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
