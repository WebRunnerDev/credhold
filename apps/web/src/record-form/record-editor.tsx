import ArrowLeft from "lucide-react/icons/arrow-left";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { useText } from "../shell/preferences";
import { ConfirmForm } from "../vault/confirm-form";
import { isProtected } from "./draft";
import { RecordForm, type RecordFormProps } from "./record-form";

interface RecordEditorProps extends RecordFormProps {
  /** Whether the user has confirmed the master password since the vault was opened. */
  isConfirmed: boolean;
  onConfirmed: () => void;
  /** Leads back to the list where only one of the two is on the screen. */
  onBack: () => void;
}

/** The form in place of the record view. It takes no less than the view to see a protected record. */
export function RecordEditor({ isConfirmed, onConfirmed, onBack, ...props }: RecordEditorProps) {
  const { records, recordForm: text } = useText();
  const { type, original } = props.form.draft;
  const isLocked = isProtected(props.form.draft, props.record) && !isConfirmed;
  return (
    <article className="grid max-w-(--zsd-x-zsd-layout-record-form-max) gap-zsd-xl">
      <Button variant="secondary" onClick={onBack} className="justify-self-start zsd-md:hidden">
        <Icon of={ArrowLeft} />
        {records.back}
      </Button>
      <h2 className="font-zsd-headline-md text-zsd-headline-md">
        {text.titles[original ? "edit" : "new"][type]}
      </h2>
      {isLocked ? <ConfirmForm onConfirmed={onConfirmed} /> : <RecordForm {...props} />}
    </article>
  );
}
