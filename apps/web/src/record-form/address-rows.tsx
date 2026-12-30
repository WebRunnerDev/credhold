import Plus from "lucide-react/icons/plus";
import X from "lucide-react/icons/x";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { TextField } from "../components/ui/text-field";
import { useText } from "../shell/preferences";
import { type AddressRow, nextKey } from "./draft";
import { type RowsProps, replace, useNextFocus } from "./rows";

const addressId = (key: number) => `record-address-${key}`;
const ADD_ADDRESS_ID = "add-address";

export function AddressRows({ rows, isBusy, onChange, faults }: RowsProps<AddressRow>) {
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
