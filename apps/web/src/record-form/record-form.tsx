import type { Folder, VaultRecord } from "@credhold/crypto";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { SubmitButton } from "../components/ui/submit-button";
import { SelectField, TextAreaField, TextField } from "../components/ui/text-field";
import type { Dictionary } from "../i18n/dictionaries";
import { useShownOutcome } from "../lib/shown-outcome";
import { usePreferences, useText } from "../shell/preferences";
import { useSequence } from "../vault/use-sequence";
import { AddressRows } from "./address-rows";
import { CustomFieldRows } from "./custom-field-rows";
import {
  asNew,
  type FormValues,
  faultsOf,
  isShownInForm,
  leftOutOf,
  type RecordDraft,
} from "./draft";
import { nameOf } from "./draft-name";
import type { OpenForm } from "./open-form";
import { PasswordField } from "./password-field";
import { SaveFailureAlert } from "./save-failure";
import { useSaving } from "./use-saving";

const ALERT_ID = "save-failure";
const NAME_ID = "record-name";

export interface RecordFormProps {
  form: OpenForm;
  /** The record that is edited, as the vault has it now. */
  record: VaultRecord | undefined;
  folders: Folder[];
  /** Gets the draft at every change, before anything else can happen. */
  onChange: (draft: RecordDraft) => void;
  onSaving: (isSaving: boolean) => void;
  onSaved: (record: VaultRecord) => void;
  onRefreshed: () => void;
  onCancel: () => void;
}

/** The fields of a login or a note. Give it a key: another record needs another form. */
export function RecordForm(props: RecordFormProps) {
  const { form, record, folders, onChange, onCancel } = props;
  const { records, recordForm: text } = useText();
  const element = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(form.draft);
  const { save, openNewVersion, work, isRunning, outcome, failedAttempts } = useSaving(props);
  const { type, original, copied, values } = draft;
  const isLogin = type === 1;
  const isBusy = work !== undefined;
  useSequence(element, false);
  useShownOutcome(element, failedAttempts, ALERT_ID);

  // A new record begins with its name. In one that is edited the user looks around first.
  const [isNew] = useState(!form.draft.original && !form.isRestored);
  useEffect(() => {
    if (isNew) document.getElementById(NAME_ID)?.focus({ preventScroll: true });
  }, [isNew]);

  const change = (part: Partial<FormValues>) => {
    // What is being saved must not become something else.
    if (isRunning.current) return;
    const changed = { ...draft, values: { ...values, ...part } };
    onChange(changed);
    setDraft(changed);
  };
  const saveAsNew = () => {
    if (isRunning.current) return;
    const copy = asNew(draft);
    onChange(copy);
    setDraft(copy);
    void save(copy);
  };
  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(draft);
  };

  // What was wrong at the last attempt and still is.
  const now = faultsOf(draft);
  const isNameWrong = outcome.faults.name && now.name;
  const wrongAddresses = now.addresses.filter((key) => outcome.faults.addresses.includes(key));
  const wrongFields = now.fields.filter((key) => outcome.faults.fields.includes(key));
  // Of a record that is gone only a new one can be saved, without some of it.
  const base = outcome.isGone ? asNew(draft).copied : (original ?? copied);
  const kept = base ? keptIn(base, records) : [];

  return (
    <form ref={element} noValidate onSubmit={onSubmit} className="grid gap-zsd-xl">
      {form.isRestored && <p className="text-muted-foreground">{text.restored}</p>}
      {copied && <p className="text-muted-foreground">{text.asNew.about}</p>}
      {outcome.failure && (
        <SaveFailureAlert
          id={ALERT_ID}
          failure={outcome.failure}
          isNotOpened={outcome.isNotOpened ?? false}
          isGone={outcome.isGone || (original !== undefined && !record)}
          name={nameOf(draft, text)}
          isOpening={work === "opening"}
          onOpenNewVersion={openNewVersion}
          asNew={
            outcome.isGone && {
              leftOut: leftOutOf(draft).map((what) => text.asNew.parts[what]),
              onSave: saveAsNew,
            }
          }
        />
      )}
      <div data-step className="grid gap-zsd-lg">
        <TextField
          id={NAME_ID}
          label={text.name}
          autoComplete="off"
          readOnly={isBusy}
          value={values.name}
          onChange={({ target }) => change({ name: target.value })}
          error={isNameWrong && text.faults.name}
        />
        {isLogin && (
          <>
            <TextField
              id="record-username"
              label={records.fields.username}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              readOnly={isBusy}
              value={values.username}
              onChange={({ target }) => change({ username: target.value })}
            />
            <PasswordField
              value={values.password}
              isBusy={isBusy}
              onChange={(password) => change({ password })}
            />
          </>
        )}
      </div>
      <div data-step className="grid gap-zsd-lg">
        {isLogin && (
          <AddressRows
            rows={values.addresses}
            isBusy={isBusy}
            onChange={(addresses) => change({ addresses })}
            faults={wrongAddresses}
          />
        )}
        <FolderField
          folders={folders}
          value={values.folderId}
          isBusy={isBusy}
          onChange={(folderId) => change({ folderId })}
        />
        <TextAreaField
          id="record-note"
          label={isLogin ? records.fields.note : records.fields.noteText}
          rows={isLogin ? 4 : 12}
          readOnly={isBusy}
          value={values.note}
          onChange={({ target }) => change({ note: target.value })}
        />
      </div>
      <CustomFieldRows
        recordType={type}
        rows={values.fields}
        faults={wrongFields}
        isBusy={isBusy}
        onChange={(fields) => change({ fields })}
      />
      {kept.length > 0 && (
        <p className="wrap-anywhere text-muted-foreground">{text.keptFields(kept.join(", "))}</p>
      )}
      <div className="flex flex-wrap gap-zsd-sm">
        <SubmitButton
          ref={null}
          labels={[text.save, text.saving]}
          progress={work === "saving" ? text.saving : undefined}
        />
        <Button variant="secondary" onClick={onCancel} className="min-h-zsd-control-height-touch">
          {text.cancel}
        </Button>
      </div>
    </form>
  );
}

/** The names of what the record has and the form does not show. */
function keptIn({ type, login, fields = [] }: VaultRecord, text: Dictionary["records"]) {
  return [
    ...(login?.totp ? [text.fields.totp] : []),
    ...(login?.fido2Credentials?.length ? [text.fields.passkey] : []),
    ...fields
      .filter((field) => !isShownInForm(field, type))
      .map(({ name }) => name || text.unnamedField),
  ];
}

interface FolderFieldProps {
  folders: Folder[];
  value: string;
  isBusy: boolean;
  onChange: (folderId: string) => void;
}

function FolderField({ folders, value, isBusy, onChange }: FolderFieldProps) {
  const { records, recordForm: text } = useText();
  const { language } = usePreferences();
  const sorted = [...folders].sort((a, b) => a.name.localeCompare(b.name, language));
  return (
    <SelectField
      id="record-folder"
      label={records.folder}
      disabled={isBusy}
      value={value}
      onChange={({ target }) => onChange(target.value)}
    >
      <option value="">{records.noFolder}</option>
      {sorted.map(({ id = "", name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
      {value && !folders.some(({ id }) => id === value) && (
        <option value={value}>{text.unreadableFolder}</option>
      )}
    </SelectField>
  );
}
