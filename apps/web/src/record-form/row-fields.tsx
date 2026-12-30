import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { CheckboxField } from "../components/ui/checkbox-field";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { SECRET_FIELD, TextField } from "../components/ui/text-field";
import { useText } from "../shell/preferences";
import { type AddressRow, type FieldRow, nextKey } from "./draft";

interface RowsProps<Row> {
  rows: Row[];
  isBusy: boolean;
  onChange: (rows: Row[]) => void;
}

const replace = <Row extends { key: number }>(rows: Row[], row: Row) =>
  rows.map((other) => (other.key === row.key ? row : other));

/** Puts the keyboard where the user goes on after a row was added or removed. */
function useNextFocus() {
  const next = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (next.current) document.getElementById(next.current)?.focus();
    next.current = undefined;
  });
  return (id: string) => {
    next.current = id;
  };
}

const addressId = (key: number) => `record-address-${key}`;
const ADD_ADDRESS_ID = "add-address";

interface AddressRowsProps extends RowsProps<AddressRow> {
  /** The keys of those that have to be corrected. */
  faults: number[];
}

export function AddressRows({ rows, isBusy, onChange, faults }: AddressRowsProps) {
  const { records, recordForm: text } = useText();
  const focusNext = useNextFocus();
  const add = () => {
    const key = nextKey(rows);
    onChange([...rows, { key, uri: "" }]);
    focusNext(addressId(key));
  };
  const remove = (key: number) => {
    onChange(rows.filter((row) => row.key !== key));
    focusNext(ADD_ADDRESS_ID);
  };
  return (
    <>
      {rows.map((row, index) => {
        const label = rows.length > 1 ? text.addressOf(index + 1) : records.fields.address;
        return (
          <TextField
            key={row.key}
            id={addressId(row.key)}
            label={label}
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={isBusy}
            value={row.uri}
            onChange={({ target }) => onChange(replace(rows, { ...row, uri: target.value }))}
            error={faults.includes(row.key) && text.faults.address}
            action={
              rows.length > 1 && (
                <IconButton
                  label={text.remove(label)}
                  disabled={isBusy}
                  onClick={() => remove(row.key)}
                >
                  <Icon of={X} />
                </IconButton>
              )
            }
          />
        );
      })}
      <Button
        id={ADD_ADDRESS_ID}
        variant="secondary"
        disabled={isBusy}
        onClick={add}
        className="justify-self-start"
      >
        <Icon of={Plus} />
        {text.addAddress}
      </Button>
    </>
  );
}

const fieldId = (key: number) => `record-field-${key}`;
const ADD_FIELD_ID = "add-field";

export function CustomFieldRows({ rows, isBusy, onChange }: RowsProps<FieldRow>) {
  const { recordForm: text } = useText();
  const focusNext = useNextFocus();
  const add = () => {
    const key = nextKey(rows);
    onChange([...rows, { key, name: "", value: "", isHidden: false }]);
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
          isBusy={isBusy}
          onChange={(changed) => onChange(replace(rows, changed))}
          onRemove={() => remove(row.key)}
        />
      ))}
      <Button
        id={ADD_FIELD_ID}
        variant="secondary"
        disabled={isBusy}
        onClick={add}
        className="justify-self-start"
      >
        <Icon of={Plus} />
        {text.addField}
      </Button>
    </section>
  );
}

interface CustomFieldRowProps {
  row: FieldRow;
  label: string;
  isBusy: boolean;
  onChange: (row: FieldRow) => void;
  onRemove: () => void;
}

function CustomFieldRow({ row, label, isBusy, onChange, onRemove }: CustomFieldRowProps) {
  const { records, recordForm: text } = useText();
  const [isRevealed, setRevealed] = useState(false);
  const { key, name, value, isHidden } = row;
  const isShown = !isHidden || isRevealed;
  const title = name || label;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a grid in every browser
    <div
      role="group"
      aria-label={title}
      className="grid gap-zsd-sm rounded-zsd-sm border border-border p-zsd-md"
    >
      <TextField
        id={fieldId(key)}
        label={text.fieldName}
        autoComplete="off"
        readOnly={isBusy}
        value={name}
        onChange={({ target }) => onChange({ ...row, name: target.value })}
        action={
          <IconButton label={text.remove(title)} disabled={isBusy} onClick={onRemove}>
            <Icon of={X} />
          </IconButton>
        }
      />
      <TextField
        id={`${fieldId(key)}-value`}
        label={text.fieldValue}
        type={isShown ? "text" : "password"}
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
      <CheckboxField
        id={`${fieldId(key)}-hidden`}
        label={text.hideValue}
        disabled={isBusy}
        checked={isHidden}
        onChange={({ target }) => onChange({ ...row, isHidden: target.checked })}
      />
    </div>
  );
}
