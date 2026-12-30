import { ChoiceMenu } from "../components/ui/choice-menu";
import { useText } from "../shell/preferences";
import { TYPE_ICONS } from "../vault/record-types";
import type { EditedType } from "./draft";

const TYPES: EditedType[] = [1, 2];

interface CreateMenuProps {
  label: string;
  /** Opens the form, which takes the focus, or the question about the one that is open. */
  onCreate: (type: EditedType) => void;
}

/** Asks what to create. */
export function CreateMenu({ label, onCreate }: CreateMenuProps) {
  const { types } = useText().records;
  const choices = TYPES.map((type) => ({
    ...{ value: type, label: types[type], icon: TYPE_ICONS[type] },
  }));
  return <ChoiceMenu label={label} choices={choices} align="end" onChoose={onCreate} />;
}
