import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import Link from "lucide-react/icons/link";
import SquareCheck from "lucide-react/icons/square-check";
import Type from "lucide-react/icons/type";
import X from "lucide-react/icons/x";
import { useState } from "react";
import { CheckboxField } from "../components/ui/checkbox-field";
import { ChoiceMenu } from "../components/ui/choice-menu";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { SECRET_FIELD, SelectField, TextField } from "../components/ui/text-field";
import { useText } from "../shell/preferences";
import { CustomFieldType, LINKED } from "../vault/record-fields";
import {
  type EditedType,
  type FieldKind,
  type FieldRow,
  fieldKindsOf,
  newField,
  nextKey,
} from "./draft";
import { type RowsProps, replace, useNextFocus } from "./rows";

const KIND_ICONS = { 0: Type, 1: EyeOff, 2: SquareCheck, 3: Link };

const fieldId = (key: number) => `record-field-${key}`;
const ADD_FIELD_ID = "add-field";

interface CustomFieldRowsProps extends RowsProps<FieldRow> {
  recordType: EditedType;
}

/** The kind of a field is chosen when it is added and stays, as in the official clients. */
export function CustomFieldRows(props: CustomFieldRowsProps) {
  const { rows, faults, isBusy, onChange, recordType } = props;
  const { recordForm: text } = useText();
  const focusNext = useNextFocus();
  const add = (kind: FieldKind) => {
    const key = nextKey(rows);
    onChange([...rows, newField(key, kind)]);
    focusNext(fieldId(key));
  };
  const remove = (key: number) => {
    onChange(rows.filter((row) => row.key !== key));
    focusNext(ADD_FIELD_ID);
  };
  return (
    <section data-step aria-labelledby="custom-fields" className="grid gap-zsd-lg">
      <h3 id="custom-fields" className="font-zsd-label-md text-zsd-label-md">
        {text.customFields}
      </h3>
      {rows.map((row, index) => (
        <CustomFieldRow
          key={row.key}
          row={row}
          label={text.customField(index + 1)}
          isWrong={faults.includes(row.key)}
          isBusy={isBusy}
          onChange={(changed) => onChange(replace(rows, changed))}
          onRemove={() => remove(row.key)}
        />
      ))}
      <ChoiceMenu
        id={ADD_FIELD_ID}
        label={text.addField}
        align="start"
        disabled={isBusy}
        choices={fieldKindsOf(recordType).map((kind) => ({
          ...{ value: kind, label: text.fieldKinds[kind], icon: KIND_ICONS[kind] },
        }))}
        onChoose={add}
      />
    </section>
  );
}

interface CustomFieldRowProps {
  row: FieldRow;
  label: string;
  isWrong: boolean;
  isBusy: boolean;
  onChange: (row: FieldRow) => void;
  onRemove: () => void;
}

function CustomFieldRow(props: CustomFieldRowProps) {
  const { row, label, isWrong, isBusy, onChange, onRemove } = props;
  const { recordForm: text } = useText();
  const title = row.name || label;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in every browser
    <div
      role="group"
      aria-label={title}
      className="grid gap-zsd-sm rounded-zsd-sm border border-border p-zsd-md"
    >
      <TextField
        id={fieldId(row.key)}
        label={text.fieldName}
        autoComplete="off"
        readOnly={isBusy}
        value={row.name}
        onChange={({ target }) => onChange({ ...row, name: target.value })}
        error={isWrong && text.faults.field}
        action={
          <IconButton label={text.remove(title)} disabled={isBusy} onClick={onRemove}>
            <Icon of={X} />
          </IconButton>
        }
      />
      <FieldValue row={row} title={title} isBusy={isBusy} onChange={onChange} />
    </div>
  );
}

interface FieldValueProps {
  row: FieldRow;
  title: string;
  isBusy: boolean;
  onChange: (row: FieldRow) => void;
}

function FieldValue({ row, title, isBusy, onChange }: FieldValueProps) {
  const { records, recordForm: text } = useText();
  const [isRevealed, setRevealed] = useState(false);
  const { type, value, linkedId } = row;
  const id = `${fieldId(row.key)}-value`;
  if (type === CustomFieldType.Boolean) {
    return (
      <CheckboxField
        id={id}
        label={text.fieldIsYes}
        disabled={isBusy}
        checked={value === "true"}
        onChange={({ target }) => onChange({ ...row, value: String(target.checked) })}
      />
    );
  }
  if (type === CustomFieldType.Linked) {
    return (
      <SelectField
        id={id}
        label={text.fieldRepeats}
        disabled={isBusy}
        value={linkedId}
        onChange={({ target }) => onChange({ ...row, linkedId: Number(target.value) })}
      >
        {Object.entries(LINKED).map(([number, field]) => (
          <option key={number} value={number}>
            {records.fields[field]}
          </option>
        ))}
      </SelectField>
    );
  }
  const isHidden = type === CustomFieldType.Hidden;
  return (
    <TextField
      id={id}
      label={text.fieldValue}
      type={isHidden && !isRevealed ? "password" : "text"}
      autoComplete="new-password"
      {...SECRET_FIELD}
      readOnly={isBusy}
      value={value}
      onChange={({ target }) => onChange({ ...row, value: target.value })}
      action={
        isHidden && (
          <IconButton
            label={isRevealed ? records.hide(title) : records.show(title)}
            onClick={() => setRevealed(!isRevealed)}
          >
            <Icon of={isRevealed ? EyeOff : Eye} />
          </IconButton>
        )
      }
    />
  );
}
