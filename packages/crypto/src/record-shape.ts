import type * as SdkTypes from "@bitwarden/sdk-internal";

// Each shape lists every field that the SDK encrypts, by its name in the protocol. `satisfies` fails
// the type check when an SDK update adds a field: until it is listed here, it is carried unread.

export const LEAF = 1;
export type Shape = { readonly [field: string]: typeof LEAF | Shape | readonly [Shape] };
type Names<T> = { [Field in keyof Required<T>]: typeof LEAF | Shape | readonly [Shape] };

const URI = { uri: LEAF, match: LEAF, uriChecksum: LEAF } satisfies Names<SdkTypes.LoginUri>;

const PASSKEY = {
  credentialId: LEAF,
  keyType: LEAF,
  keyAlgorithm: LEAF,
  keyCurve: LEAF,
  keyValue: LEAF,
  rpId: LEAF,
  userHandle: LEAF,
  userName: LEAF,
  counter: LEAF,
  rpName: LEAF,
  userDisplayName: LEAF,
  discoverable: LEAF,
  creationDate: LEAF,
} satisfies Names<SdkTypes.Fido2Credential>;

const LOGIN = {
  username: LEAF,
  password: LEAF,
  passwordRevisionDate: LEAF,
  uris: [URI],
  totp: LEAF,
  autofillOnPageLoad: LEAF,
  httpAuthenticationEnabled: LEAF,
  fido2Credentials: [PASSKEY],
} satisfies Names<SdkTypes.Login>;

const CARD = {
  cardholderName: LEAF,
  brand: LEAF,
  number: LEAF,
  expMonth: LEAF,
  expYear: LEAF,
  code: LEAF,
} satisfies Names<SdkTypes.Card>;

const IDENTITY = {
  title: LEAF,
  firstName: LEAF,
  middleName: LEAF,
  lastName: LEAF,
  address1: LEAF,
  address2: LEAF,
  address3: LEAF,
  city: LEAF,
  state: LEAF,
  postalCode: LEAF,
  country: LEAF,
  company: LEAF,
  email: LEAF,
  phone: LEAF,
  ssn: LEAF,
  username: LEAF,
  passportNumber: LEAF,
  licenseNumber: LEAF,
} satisfies Names<SdkTypes.Identity>;

const SECURE_NOTE = { type: LEAF } satisfies Names<SdkTypes.SecureNote>;

/** The SDK calls the last field `fingerprint`. */
const SSH_KEY = { privateKey: LEAF, publicKey: LEAF, keyFingerprint: LEAF } satisfies Names<
  Omit<SdkTypes.SshKey, "fingerprint"> & { keyFingerprint: string }
>;

const BANK_ACCOUNT = {
  bankName: LEAF,
  nameOnAccount: LEAF,
  accountType: LEAF,
  accountNumber: LEAF,
  routingNumber: LEAF,
  branchNumber: LEAF,
  pin: LEAF,
  swiftCode: LEAF,
  iban: LEAF,
  bankContactPhone: LEAF,
} satisfies Names<SdkTypes.BankAccount>;

const DRIVERS_LICENSE = {
  firstName: LEAF,
  middleName: LEAF,
  lastName: LEAF,
  dateOfBirth: LEAF,
  licenseNumber: LEAF,
  issuingCountry: LEAF,
  issuingState: LEAF,
  issueDate: LEAF,
  expirationDate: LEAF,
  issuingAuthority: LEAF,
  licenseClass: LEAF,
} satisfies Names<SdkTypes.DriversLicense>;

const PASSPORT = {
  surname: LEAF,
  givenName: LEAF,
  dateOfBirth: LEAF,
  sex: LEAF,
  birthPlace: LEAF,
  nationality: LEAF,
  issuingCountry: LEAF,
  passportNumber: LEAF,
  passportType: LEAF,
  nationalIdentificationNumber: LEAF,
  issuingAuthority: LEAF,
  issueDate: LEAF,
  expirationDate: LEAF,
} satisfies Names<SdkTypes.Passport>;

const FIELD = {
  name: LEAF,
  value: LEAF,
  type: LEAF,
  linkedId: LEAF,
} satisfies Names<SdkTypes.Field>;

const PASSWORD_HISTORY = {
  password: LEAF,
  lastUsedDate: LEAF,
} satisfies Names<SdkTypes.PasswordHistory>;

export const RECORD = {
  name: LEAF,
  notes: LEAF,
  login: LOGIN,
  card: CARD,
  identity: IDENTITY,
  secureNote: SECURE_NOTE,
  sshKey: SSH_KEY,
  bankAccount: BANK_ACCOUNT,
  driversLicense: DRIVERS_LICENSE,
  passport: PASSPORT,
  fields: [FIELD],
  passwordHistory: [PASSWORD_HISTORY],
} satisfies Names<Omit<SdkTypes.Cipher, (typeof METADATA)[number] | "data" | NotReadYet>>;

export const FOLDER = { name: LEAF } satisfies Names<
  Omit<SdkTypes.Folder, (typeof FOLDER_METADATA)[number]>
>;

/** What our interface shows of a record besides its encrypted content. */
export const METADATA = [
  "id",
  "folderId",
  "type",
  "favorite",
  "reprompt",
  "key",
  "creationDate",
  "revisionDate",
  "deletedDate",
  "archivedDate",
] as const;

export const FOLDER_METADATA = ["id", "revisionDate"] as const;

/** Fields that the SDK knows and we only carry, in `otherFields`. */
type NotReadYet =
  | "organizationId"
  | "collectionIds"
  | "organizationUseTotp"
  | "edit"
  | "viewPassword"
  | "permissions"
  | "localData"
  | "attachments"
  | "partialData";

/** Fields of the encrypted form that we write anew every time. */
export const REWRITTEN = ["data", "encryptedFor", "encryptedByKeyId"];

export const RecordType = {
  Login: 1,
  SecureNote: 2,
  Card: 3,
  Identity: 4,
  SshKey: 5,
  BankAccount: 6,
  DriversLicense: 7,
  Passport: 8,
} as const satisfies Record<string, SdkTypes.CipherType>;

/** The section of a record that holds the content of its type. */
export const SECTIONS = {
  [RecordType.Login]: "login",
  [RecordType.SecureNote]: "secureNote",
  [RecordType.Card]: "card",
  [RecordType.Identity]: "identity",
  [RecordType.SshKey]: "sshKey",
  [RecordType.BankAccount]: "bankAccount",
  [RecordType.DriversLicense]: "driversLicense",
  [RecordType.Passport]: "passport",
} as const satisfies Record<VaultRecord["type"], keyof typeof RECORD>;

/**
 * Fields of this object that the package does not read, such as those of a newer official client, as
 * the server sent them. They go back to the server **not encrypted**, so nothing else may be put here.
 * The one change on the way back: when a v1 record gets a new key, for it had none of its own or it is
 * a copy, what was encrypted in them is encrypted again with that key.
 *
 * Unknown fields inside the sealed content of a v2 record are not here: the SDK drops them, and they
 * are lost when the record is saved.
 */
interface WithOtherFields {
  otherFields?: { [field: string]: unknown };
}

type Texts<S> = { [Field in keyof S]?: string } & WithOtherFields;

export interface LoginUri extends WithOtherFields {
  uri?: string;
  match?: number;
}

/** A passkey stored in a login. `keyValue` is its private key: content of the record, like a password. */
export interface Passkey extends WithOtherFields {
  credentialId: string;
  keyType: string;
  keyAlgorithm: string;
  keyCurve: string;
  keyValue: string;
  rpId: string;
  userHandle?: string;
  userName?: string;
  counter: string;
  rpName?: string;
  userDisplayName?: string;
  discoverable: string;
  creationDate: string;
}

export interface Login extends WithOtherFields {
  username?: string;
  password?: string;
  passwordRevisionDate?: string;
  uris?: LoginUri[];
  totp?: string;
  autofillOnPageLoad?: boolean;
  httpAuthenticationEnabled?: boolean;
  fido2Credentials?: Passkey[];
}

export type Card = Texts<typeof CARD>;
export type Identity = Texts<typeof IDENTITY>;
export type BankAccount = Texts<typeof BANK_ACCOUNT>;
/** Dates are `YYYY-MM-DD`. */
export type DriversLicense = Texts<typeof DRIVERS_LICENSE>;
/** Dates are `YYYY-MM-DD`. */
export type Passport = Texts<typeof PASSPORT>;

export interface SshKey extends WithOtherFields {
  privateKey: string;
  publicKey: string;
  keyFingerprint: string;
}

export interface CustomField extends WithOtherFields {
  name?: string;
  value?: string;
  type: number;
  linkedId?: number;
}

export interface PasswordHistoryEntry extends WithOtherFields {
  password: string;
  lastUsedDate: string;
}

/**
 * A decrypted record. Names and numbers are those of the protocol. An empty value is absent: the
 * package never returns `null`, an empty list, an empty `totp`, or `httpAuthenticationEnabled: false`.
 */
export interface VaultRecord extends WithOtherFields {
  id?: string;
  folderId?: string;
  type: (typeof RecordType)[keyof typeof RecordType];
  favorite: boolean;
  /** 1 to ask for the master password before showing the record. */
  reprompt: number;
  /** The record's own key, wrapped with the user key. Keep it: `encryptRecord` reuses it. */
  key?: string;
  creationDate?: string;
  revisionDate?: string;
  deletedDate?: string;
  archivedDate?: string;
  name: string;
  notes?: string;
  login?: Login;
  card?: Card;
  identity?: Identity;
  secureNote?: { type: number } & WithOtherFields;
  sshKey?: SshKey;
  bankAccount?: BankAccount;
  driversLicense?: DriversLicense;
  passport?: Passport;
  fields?: CustomField[];
  passwordHistory?: PasswordHistoryEntry[];
}

/** A record as the protocol carries it, in JSON with camelCase names. */
export interface EncryptedRecord {
  type: number;
  [field: string]: unknown;
}

/** A folder of the personal vault. */
export interface Folder extends WithOtherFields {
  id?: string;
  name: string;
  revisionDate?: string;
}

/** A folder as the protocol carries it, in JSON with camelCase names. */
export interface EncryptedFolder {
  name: string;
  [field: string]: unknown;
}
