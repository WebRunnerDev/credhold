import type { CustomField, LoginUri, VaultRecord } from "@credhold/crypto";
import { CustomFieldType, LINKED } from "../vault/record-fields";
import { withHistory } from "../vault-client/password-history";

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

/** The kinds of custom fields that the form knows, by their numbers in the protocol. */
export type FieldKind = (typeof CustomFieldType)[keyof typeof CustomFieldType];

export interface FieldRow extends Row {
  name: string;
  /** Of a yes/no field "true" or "false", and of a linked one empty. */
  value: string;
  type: FieldKind;
  /** Which field of the login a linked one repeats: a key of `LINKED`. */
  linkedId?: number;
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
  /** Only those that `isShownInForm`. */
  fields: FieldRow[];
}

export type EditedType = 1 | 2;

/** A record being written. It can be stored as JSON while the vault is locked. */
export interface RecordDraft {
  /** Another one for every form, and the same after a lock. */
  form: string;
  type: EditedType;
  /** The record that is edited, as it was when the edit began. A new one has none. */
  original?: VaultRecord;
  /** For a new record in place of one that is gone: what it takes from that one. */
  copied?: VaultRecord;
  /** What was in the form at the beginning. */
  started: FormValues;
  values: FormValues;
}

/** The number of the protocol for a rule that takes the address for a regular expression. */
const REGULAR_EXPRESSION = 4;

/** The other types are edited only in the official apps. */
export const isEditedHere = (type: number): type is EditedType => type === 1 || type === 2;

const { Text, Hidden, Boolean: YesNo, Linked } = CustomFieldType;

/** What can be added. A note has nothing that a linked field could repeat. */
export const fieldKindsOf = (type: EditedType): FieldKind[] =>
  type === 1 ? [Text, Hidden, YesNo, Linked] : [Text, Hidden, YesNo];

type ShownField = CustomField & { type: FieldKind };

/** Whether the form knows the field and what it repeats. It names the others and keeps them. */
export function isShownInForm(field: CustomField, recordType: number): field is ShownField {
  if (field.type !== Linked) return [Text, Hidden, YesNo].some((type) => type === field.type);
  return recordType === 1 && (field.linkedId ?? 0) in LINKED;
}

/** A field with nothing in it. */
export const newField = (key: number, type: FieldKind): FieldRow => ({
  ...{ key, type, name: "", value: type === YesNo ? "false" : "" },
  ...(type === Linked && { linkedId: 100 }),
});

const NOTHING: FormValues = {
  ...{ name: "", username: "", password: "", note: "", folderId: "", addresses: [], fields: [] },
};

export function newDraft(type: EditedType): RecordDraft {
  const started = { ...NOTHING, addresses: type === 1 ? [{ key: 0, uri: "" }] : [] };
  return { form: crypto.randomUUID(), type, started, values: started };
}

export function draftOf(record: VaultRecord): RecordDraft {
  const { type } = record;
  if (!isEditedHere(type)) throw new TypeError("Records of this type are not edited here");
  const started = valuesOf(record);
  return { form: crypto.randomUUID(), type, original: record, started, values: started };
}

/**
 * The draft of a new record in place of one that is gone. It has all that the form shows and does not
 * show, but for what makes a record that one, and for what the official clients leave out of a copy:
 * `cipher-form.component.ts` in libs/vault/src/cipher-form of https://github.com/bitwarden/clients
 * drops the passkeys, and the request of a new record has no password history. The key goes along to
 * read what is encrypted with it, and the new record gets another.
 */
export function asNew(draft: RecordDraft): RecordDraft {
  const { original, ...rest } = draft;
  const copied = original ? copyOf(original) : draft.copied;
  return { ...rest, form: crypto.randomUUID(), copied };
}

function copyOf(record: VaultRecord): VaultRecord {
  const { id, creationDate, revisionDate, deletedDate, archivedDate, ...rest } = record;
  const { passwordHistory, ...copy } = rest;
  if (!copy.login) return copy;
  const { fido2Credentials, ...login } = copy.login;
  return { ...copy, login };
}

/** What a new record in place of the edited one would go without, and a saved edit would not. */
export function leftOutOf(draft: RecordDraft): ("passkey" | "earlierPasswords")[] {
  const { original } = draft;
  if (!original) return [];
  const { passwordHistory } = withHistory(applyDraft(draft), original, new Date());
  return [
    ...(original.login?.fido2Credentials?.length ? ["passkey" as const] : []),
    ...(passwordHistory ? ["earlierPasswords" as const] : []),
  ];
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
    if (!isShownInForm(field, record.type)) return [];
    const { name = "", type, linkedId } = field;
    const row = { key: from, from, name, value: valueIn(field), type };
    return [type === Linked ? { ...row, linkedId } : row];
  });
  return { name, username, password, note: notes, folderId, addresses, fields };
}

/** As the official clients read it: a yes/no field without a value says no. */
const valueIn = ({ type, value = "" }: CustomField) =>
  type === YesNo ? String(value === "true") : value;

/** Whether the master password guards what is in the form. `record` is the edited one as it is now. */
export const isProtected = ({ original, copied }: RecordDraft, record: VaultRecord | undefined) =>
  [original, copied, record].some((one) => one?.reprompt);

/** The key of a row to be added. */
export const nextKey = (rows: Row[]) => Math.max(-1, ...rows.map(({ key }) => key)) + 1;

/** Whether the user would lose something if the form were closed. */
export const isChanged = ({ started, values, copied }: RecordDraft) =>
  copied !== undefined ||
  JSON.stringify(withoutBlanks(started)) !== JSON.stringify(withoutBlanks(values));

const withoutBlanks = (values: FormValues): FormValues => ({
  ...values,
  addresses: values.addresses.filter(({ from, uri }) => from !== undefined || uri),
  fields: values.fields.filter((row) => row.from !== undefined || !isBlank(row)),
});

/** Whether it says nothing. A yes/no or a linked field always says something. */
const isBlank = ({ name, value, type }: FieldRow) =>
  !name && !value && type !== YesNo && type !== Linked;

/** Whether the record already has what the draft would save. A folder left alone is not saved. */
export function isInRecord({ started, values }: RecordDraft, record: VaultRecord) {
  const there = valuesOf(record);
  const folderId = values.folderId === started.folderId ? there.folderId : values.folderId;
  return JSON.stringify(contentOf({ ...values, folderId })) === JSON.stringify(contentOf(there));
}

const contentOf = (values: FormValues) => ({
  ...{ ...values, name: values.name.trim() },
  addresses: values.addresses.map(({ uri }) => uri.trim()).filter(Boolean),
  fields: values.fields
    .filter((row) => !isBlank(row))
    .map(({ name, value, type, linkedId }) => [name, value, type, linkedId]),
});

export interface Faults {
  name: boolean;
  /** The keys of their rows. */
  addresses: number[];
  fields: number[];
}

/**
 * What has to be corrected. What the record had already is not judged again. A yes/no or a linked field
 * is nothing without a name.
 */
export function faultsOf({ started, values }: RecordDraft): Faults {
  const before = new Set(started.addresses.map(({ uri }) => uri));
  const isWrong = ({ uri, isPattern }: AddressRow) =>
    !isPattern && !before.has(uri) && /\s/.test(uri.trim());
  const wasUnnamed = ({ key, from }: FieldRow) =>
    from !== undefined && !started.fields.find((row) => row.key === key)?.name;
  const isUnnamed = (row: FieldRow) =>
    (row.type === YesNo || row.type === Linked) && !row.name.trim() && !wasUnnamed(row);
  return {
    name: !values.name.trim(),
    addresses: values.addresses.filter(isWrong).map(({ key }) => key),
    fields: values.fields.filter(isUnnamed).map(({ key }) => key),
  };
}

/**
 * The record to save: the one that the form began with, if any, with the values of the form in it.
 * Whatever the form does not show stays as it is.
 */
export function applyDraft(draft: RecordDraft): VaultRecord {
  const { type, original, copied, started, values } = draft;
  const record = original ?? copied;
  const edited: VaultRecord = record
    ? { ...record }
    : { type, name: "", favorite: false, reprompt: 0 };
  if (!record && type === 2) edited.secureNote = { type: 0 };
  if (!record || values.name !== started.name) edited.name = values.name.trim();
  put(edited, "notes", values.note, started.note);
  put(edited, "folderId", values.folderId, started.folderId);
  if (type === 1) {
    edited.login = { ...record?.login };
    put(edited.login, "username", values.username, started.username);
    put(edited.login, "password", values.password, started.password);
    putList(edited.login, "uris", editedUris(values.addresses, record?.login?.uris ?? []));
  }
  putList(edited, "fields", editedFields(values.fields, record?.fields ?? [], type));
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
function editedFields(rows: FieldRow[], before: CustomField[], recordType: EditedType) {
  const kept = before.flatMap((field, index) => {
    if (!isShownInForm(field, recordType)) return [field];
    const row = rows.find(({ from }) => from === index);
    return row ? editedField(row, field) : [];
  });
  const added = rows.filter(({ from }) => from === undefined);
  return [...kept, ...added.flatMap((row) => editedField(row))];
}

function editedField(row: FieldRow, before?: CustomField): CustomField[] {
  const { name, value, type, linkedId } = row;
  const valueBefore = before ? valueIn(before) : "";
  const isSame = (before?.name ?? "") === name && valueBefore === value;
  if (before && isSame && before.linkedId === (linkedId ?? before.linkedId)) return [before];
  if (isBlank(row)) return [];
  const field: CustomField = { ...before, type };
  put(field, "name", name, before?.name ?? "");
  put(field, "value", value, valueBefore);
  if (type === Linked) field.linkedId = linkedId;
  return [field];
}
