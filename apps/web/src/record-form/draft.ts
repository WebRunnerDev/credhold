import type { CustomField, LoginUri, VaultRecord } from "@credhold/crypto";

/** A row of the form. `from` is its place in the record, and a new row has none. */
interface Row {
  /** Unique within its list, also after other rows are removed. */
  key: number;
  from?: number;
}

export interface AddressRow extends Row {
  uri: string;
  /** A regular expression, which may have anything in it. */
  isPattern?: boolean;
}

export interface FieldRow extends Row {
  name: string;
  value: string;
  isHidden: boolean;
}

/** What the user can change. Empty texts stand for what is not filled in. */
export interface FormValues {
  name: string;
  username: string;
  password: string;
  note: string;
  /** Empty for no folder. */
  folderId: string;
  addresses: AddressRow[];
  /** Only texts and hidden values: the form does not show fields of the other kinds. */
  fields: FieldRow[];
}

export type EditedType = 1 | 2;

/** A record being written. It can be stored as JSON while the vault is locked. */
export interface RecordDraft {
  type: EditedType;
  /** The record that is edited, and its revision that the edit began from. A new one has neither. */
  id?: string;
  revisionDate?: string;
  /** Whether the owner of the record wants the master password asked again before it is shown. */
  isProtected?: boolean;
  /** What was in the form at the beginning. */
  started: FormValues;
  values: FormValues;
}

const FieldType = { Text: 0, Hidden: 1 };
/** The number of the protocol for a rule that takes the address for a regular expression. */
const REGULAR_EXPRESSION = 4;

/** The other types are edited only in the official apps. */
export const isEditedHere = (type: number): type is EditedType => type === 1 || type === 2;

export const isShownInForm = ({ type }: CustomField) =>
  type === FieldType.Text || type === FieldType.Hidden;

const NOTHING: FormValues = {
  ...{ name: "", username: "", password: "", note: "", folderId: "", addresses: [], fields: [] },
};

export function newDraft(type: EditedType): RecordDraft {
  const started = { ...NOTHING, addresses: type === 1 ? [{ key: 0, uri: "" }] : [] };
  return { type, started, values: started };
}

export function draftOf(record: VaultRecord): RecordDraft {
  const { id, type, revisionDate } = record;
  if (!isEditedHere(type)) throw new TypeError("Records of this type are not edited here");
  const started = valuesOf(record);
  const isProtected = record.reprompt !== 0;
  return { type, id, revisionDate, isProtected, started, values: started };
}

function valuesOf(record: VaultRecord): FormValues {
  const { name, login, notes = "", folderId = "" } = record;
  const { username = "", password = "", uris = [] } = login ?? {};
  const addresses: AddressRow[] = uris.map(({ uri = "", match }, from) => ({
    ...{ key: from, from, uri },
    isPattern: match === REGULAR_EXPRESSION,
  }));
  if (record.type === 1 && addresses.length === 0) addresses.push({ key: 0, uri: "" });
  const fields = (record.fields ?? []).flatMap((field, from) => {
    const { name = "", value = "", type } = field;
    const row = { key: from, from, name, value, isHidden: type === FieldType.Hidden };
    return isShownInForm(field) ? [row] : [];
  });
  return { name, username, password, note: notes, folderId, addresses, fields };
}

/** The key of a row to be added. */
export const nextKey = (rows: Row[]) => Math.max(-1, ...rows.map(({ key }) => key)) + 1;

/** Whether the user would lose something if the form were closed. */
export const isChanged = ({ started, values }: RecordDraft) =>
  JSON.stringify(withoutBlanks(started)) !== JSON.stringify(withoutBlanks(values));

const withoutBlanks = (values: FormValues): FormValues => ({
  ...values,
  addresses: values.addresses.filter(({ from, uri }) => from !== undefined || uri),
  fields: values.fields.filter(({ from, name, value }) => from !== undefined || name || value),
});

/** Whether the record already has what the draft would save. */
export const isInRecord = ({ values }: RecordDraft, record: VaultRecord) =>
  JSON.stringify(contentOf(values)) === JSON.stringify(contentOf(valuesOf(record)));

const contentOf = (values: FormValues) => ({
  ...{ ...values, name: values.name.trim() },
  addresses: values.addresses.map(({ uri }) => uri.trim()).filter(Boolean),
  fields: values.fields
    .filter(({ name, value }) => name || value)
    .map(({ name, value, isHidden }) => [name, value, isHidden]),
});

export interface Faults {
  name: boolean;
  /** The keys of their rows. */
  addresses: number[];
}

/** What has to be corrected. An address that the record had already is not judged again. */
export function faultsOf({ started, values }: RecordDraft): Faults {
  const before = new Set(started.addresses.map(({ uri }) => uri));
  const isWrong = ({ uri, isPattern }: AddressRow) => {
    const address = uri.trim();
    return (
      address && !isPattern && !before.has(uri) && (/\s/.test(address) || !/[.:]/.test(address))
    );
  };
  return {
    name: !values.name.trim(),
    addresses: values.addresses.filter(isWrong).map(({ key }) => key),
  };
}

/**
 * The record to save: the one that the form began with, or nothing for a new one, with the values of
 * the form in it. Whatever the form does not show stays as it is.
 */
export function applyDraft(draft: RecordDraft, record?: VaultRecord): VaultRecord {
  const { type, started, values } = draft;
  const edited: VaultRecord = record
    ? { ...record }
    : { type, name: "", favorite: false, reprompt: 0 };
  if (!record && type === 2) edited.secureNote = { type: 0 };
  if (!record || values.name !== started.name) edited.name = values.name.trim();
  put(edited, "notes", values.note, started.note);
  // Moving a record does not change its revision date, so it may be in another folder by now.
  put(edited, "folderId", values.folderId, started.folderId);
  if (type === 1) {
    edited.login = { ...record?.login };
    put(edited.login, "username", values.username, started.username);
    put(edited.login, "password", values.password, started.password);
    putList(edited.login, "uris", editedUris(values.addresses, record?.login?.uris ?? []));
  }
  putList(edited, "fields", editedFields(values.fields, record?.fields ?? []));
  return edited;
}

/** Sets a text that was changed, and takes the field away if nothing is left of it. */
function put<Field extends string>(
  target: { [name in Field]?: string },
  field: Field,
  value: string,
  before: string,
) {
  if (value === before) return;
  if (value) target[field] = value;
  else delete target[field];
}

function putList<Field extends string, Item>(
  target: { [name in Field]?: Item[] },
  field: Field,
  items: Item[],
) {
  if (items.length > 0) target[field] = items;
  else delete target[field];
}

function editedUris(rows: AddressRow[], before: LoginUri[]): LoginUri[] {
  return rows.flatMap((row) => {
    const original = row.from === undefined ? undefined : before[row.from];
    if (original && (original.uri ?? "") === row.uri) return [original];
    // A space at an end of a regular expression may be meant.
    const uri = row.isPattern ? row.uri : row.uri.trim();
    return uri.trim() ? [{ ...original, uri }] : [];
  });
}

/** The fields that the form does not show stay in their places among those that it does. */
function editedFields(rows: FieldRow[], before: CustomField[]): CustomField[] {
  const kept = before.flatMap((field, index) => {
    if (!isShownInForm(field)) return [field];
    const row = rows.find(({ from }) => from === index);
    return row ? editedField(row, field) : [];
  });
  const added = rows.filter(({ from }) => from === undefined);
  return [...kept, ...added.flatMap((row) => editedField(row))];
}

function editedField({ name, value, isHidden }: FieldRow, before?: CustomField): CustomField[] {
  const type = isHidden ? FieldType.Hidden : FieldType.Text;
  const isSame = (before?.name ?? "") === name && (before?.value ?? "") === value;
  if (before && isSame && before.type === type) return [before];
  if (!name && !value) return [];
  const field: CustomField = { ...before, type };
  put(field, "name", name, before?.name ?? "");
  put(field, "value", value, before?.value ?? "");
  return [field];
}
