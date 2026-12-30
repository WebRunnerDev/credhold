import type { CustomField, VaultRecord } from "@credhold/crypto";
import type { Dictionary } from "../i18n/dictionaries";

export interface RecordField {
  /** Unique within the record. */
  id: string;
  label: string;
  /** Empty only in a field that the user has named and not filled in. */
  value: string;
  /** Hidden until the user asks for it. */
  isSecret?: boolean;
  /** Set in the typeface of data, as every secret is. */
  isData?: boolean;
  /** What is shown is not a value of the record: words of the interface, a summary, or nothing. */
  hasNoCopy?: boolean;
  /** What the record is opened for. At most one. */
  isMain?: boolean;
}

type Text = Dictionary["records"];
type Labels = Text["fields"];

/** The sections whose fields are all texts, in the order of the screen. */
const LAYOUT = {
  identity: [
    ...["title", "firstName", "middleName", "lastName", "username", "company", "email", "phone"],
    ...["ssn", "passportNumber", "licenseNumber", "address1", "address2", "address3", "city"],
    ...["state", "postalCode", "country"],
  ],
  sshKey: ["publicKey", "keyFingerprint", "privateKey"],
  bankAccount: [
    ...["bankName", "nameOnAccount", "accountType", "accountNumber", "routingNumber"],
    ...["branchNumber", "pin", "swiftCode", "iban", "bankContactPhone"],
  ],
  driversLicense: [
    ...["firstName", "middleName", "lastName", "dateOfBirth", "licenseNumber", "issuingCountry"],
    ...["issuingState", "issueDate", "expirationDate", "issuingAuthority", "licenseClass"],
  ],
  passport: [
    ...["surname", "givenName", "dateOfBirth", "sex", "birthPlace", "nationality"],
    ...["issuingCountry", "passportNumber", "passportType", "nationalIdentificationNumber"],
    ...["issuingAuthority", "issueDate", "expirationDate"],
  ],
} as const satisfies { [Section in keyof VaultRecord]?: readonly (keyof Labels)[] };

const SECRETS = new Set<string>([
  ...["ssn", "passportNumber", "licenseNumber", "nationalIdentificationNumber"],
  ...["accountNumber", "pin", "iban", "privateKey"],
]);
const DATA = new Set<string>(["publicKey", "keyFingerprint", "swiftCode", "routingNumber"]);

export const CustomFieldType = { Text: 0, Hidden: 1, Boolean: 2, Linked: 3 } as const;
/** The numbers of the protocol for the fields that a custom field of a login may repeat. */
export const LINKED: Record<number, "username" | "password"> = { 100: "username", 101: "password" };

/** The fields that are filled in or that the user has named, in the order of the screen. */
export function fieldsOf(record: VaultRecord, text: Text): RecordField[] {
  const { fields: labels } = text;
  const fields: RecordField[] = [
    ...loginFields(record, labels),
    ...cardFields(record, labels),
    ...plainFields(record, labels),
    ...(record.fields ?? []).map((field, index) => customField(field, `custom-${index}`, text)),
    {
      id: "notes",
      label: record.secureNote ? labels.noteText : labels.note,
      value: record.notes ?? "",
    },
    ...(record.passwordHistory ?? []).map(({ password }, index) => ({
      ...{ id: `earlier-${index}`, label: labels.earlierPassword, value: password },
      isSecret: true,
    })),
  ];
  return fields.filter(({ value, hasNoCopy }) => value || hasNoCopy);
}

function loginFields({ login }: VaultRecord, labels: Labels): RecordField[] {
  if (!login) return [];
  return [
    { id: "username", label: labels.username, value: login.username ?? "" },
    {
      ...{ id: "password", label: labels.password, value: login.password ?? "" },
      ...{ isSecret: true, isMain: true },
    },
    ...(login.uris ?? []).map(({ uri = "" }, index) => ({
      ...{ id: `address-${index}`, label: labels.address, value: uri },
    })),
    { id: "totp", label: labels.totp, value: login.totp ?? "", isSecret: true },
    ...(login.fido2Credentials ?? []).map(({ rpId, userName }, index) => ({
      id: `passkey-${index}`,
      label: labels.passkey,
      value: [rpId, userName].filter(Boolean).join(", "),
      hasNoCopy: true,
    })),
  ];
}

function cardFields({ card }: VaultRecord, labels: Labels): RecordField[] {
  if (!card) return [];
  const { expMonth, expYear } = card;
  return [
    { id: "cardholderName", label: labels.cardholderName, value: card.cardholderName ?? "" },
    { id: "brand", label: labels.brand, value: card.brand ?? "" },
    { id: "number", label: labels.number, value: card.number ?? "", isSecret: true },
    {
      ...{ id: "expires", label: labels.expirationDate, isData: true },
      value: [expMonth?.padStart(2, "0"), expYear].filter(Boolean).join("/"),
    },
    { id: "code", label: labels.code, value: card.code ?? "", isSecret: true },
  ];
}

function plainFields(record: VaultRecord, labels: Labels): RecordField[] {
  return Object.entries(LAYOUT).flatMap(([section, names]) => {
    const content = record[section as keyof typeof LAYOUT] as Record<string, unknown> | undefined;
    if (!content) return [];
    return names.map((name) => ({
      ...{ id: name, label: labels[name], value: String(content[name] ?? "") },
      ...{ isSecret: SECRETS.has(name), isData: DATA.has(name) },
    }));
  });
}

function customField(field: CustomField, id: string, text: Text): RecordField {
  const { name, value = "", type, linkedId = 0 } = field;
  const label = name || text.unnamedField;
  if (type === CustomFieldType.Boolean) {
    return { id, label, value: value === "true" ? text.yes : text.no, hasNoCopy: true };
  }
  if (type === CustomFieldType.Linked) {
    const linked = LINKED[linkedId];
    const target = linked ? text.sameAs(text.fields[linked]) : text.sameAsAnother;
    return { id, label, value: target, hasNoCopy: true };
  }
  // Without a name either, it says nothing to the user.
  if (!value && name) return { id, label, value, isSecret: false, hasNoCopy: true };
  return { id, label, value, isSecret: type === CustomFieldType.Hidden };
}
