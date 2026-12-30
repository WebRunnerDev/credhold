/** The form that creates and edits a login or a note. */
export const recordForm = {
  create: "Create",
  createFirst: "Create a record",
  edit: "Edit",
  created: "The record is created",
  saved: "The changes are saved",
  titles: {
    new: { 1: "New login", 2: "New note" },
    edit: { 1: "Edit login", 2: "Edit note" },
  },
  name: "Name",
  addressOf: (number: number) => `Address ${number}`,
  addAddress: "Add address",
  unreadableFolder: "A folder that could not be read",
  customFields: "Custom fields",
  customField: (number: number) => `Field ${number}`,
  /** What a question calls the record, inside a sentence. */
  called: {
    name: (name: string) => `“${name}”`,
    new: { 1: "the new login", 2: "the new note" },
    unnamed: { 1: "the login without a name", 2: "the note without a name" },
  },
  stillSaving:
    "Your last changes to this record are still being saved. You can edit it after that.",
  fieldName: "Field name",
  fieldValue: "Value",
  /** By the numbers of the protocol. */
  fieldKinds: { 0: "Text", 1: "Hidden value", 2: "Yes or no", 3: "Same as username or password" },
  /** The label of a checkbox. */
  fieldIsYes: "Value is “Yes”",
  fieldRepeats: "Same as",
  addField: "Add field",
  remove: (label: string) => `Remove: ${label}`,
  keptFields: (names: string) =>
    `Not shown in this form and kept as they are: ${names}. Edit them in an official app.`,
  save: "Save",
  saving: "Saving…",
  cancel: "Cancel",
  faults: {
    name: "Enter a name: it is how you find the record in the list.",
    address: "Remove the spaces inside the address. Example: https://dash.example.net",
    field: "Enter a field name, or remove the field.",
  },
  saveAgain: "Save again",
  failures: {
    "out-of-date": {
      what: "The record was not saved: it was changed on another device.",
      next: "What you entered is still in the form, and the other change is not overwritten. Copy what you need from the form and open the new version.",
    },
    "record-gone": {
      what: "The record was not saved: it is not in the list any more.",
      next: "It was deleted or archived on another device. What you entered is still in the form. Save it as a new record, or copy what you need before you close the form.",
    },
    "record-too-large": {
      what: "The record was not saved: it is too large.",
      next: "Shorten the note or the fields. What you entered is still in the form.",
    },
    "too-many-attempts": {
      what: "The record was not saved: too many requests.",
      next: "Wait a minute and try again. What you entered is still in the form.",
    },
    network: {
      what: "The record was not saved.",
      next: "The server did not answer. Everything you entered is still in the form.",
    },
    server: {
      what: "The record was not saved.",
      next: "The server could not do it. Everything you entered is still in the form. If it keeps failing, tell the server admin.",
    },
    unexpected: {
      what: "The record was not saved.",
      next: "Something went wrong in the browser. Everything you entered is still in the form.",
    },
  },
  newVersion: {
    open: "Open the new version",
    opening: "Opening…",
    refreshList: "Close the form and refresh the list",
    title: "Open the new version?",
    titleGone: "Close the form?",
    about: (what: string) => `What you entered for ${what} will be lost.`,
    confirm: "Open and lose my changes",
    confirmGone: "Close and lose my changes",
    /** The reason follows, the same as of a save that failed. */
    failed: "The new version did not load.",
    gone: "This record is not in the list any more: it was deleted or archived on another device.",
  },
  asNew: {
    save: "Save as a new record",
    leftOut: (parts: string) => `The new record will not have: ${parts}.`,
    parts: { passkey: "the passkey", earlierPasswords: "earlier passwords" },
    about: "This will be saved as a new record: the old one was deleted or archived.",
  },
  unsaved: {
    title: "Close the form without saving?",
    about: (what: string) => `Your changes to ${what} will be lost.`,
    stay: "Back to the form",
    leave: "Close without saving",
    whileSaving: {
      title: "Close the form before the save ends?",
      about: (what: string) =>
        `Your changes to ${what} are on their way to the server. They may be saved even if you close the form.`,
      leave: "Close the form",
    },
  },
  restored: "These are your unsaved changes from before the lock.",
  notRestored: {
    what: "Your unsaved changes could not be brought back.",
    next: "Check the record and enter them again.",
  },
  showPassword: "Show the password",
  hidePassword: "Hide the password",
  generator: {
    open: "Generator",
    title: "Password generator",
    result: "New password",
    another: "Another one",
    strength: (bits: number) =>
      `Strength: ${bits} bits, ${bits < 60 ? "weak" : bits < 100 ? "good" : "excellent"}`,
    length: "Length",
    lengthAsNumber: "Length as a number",
    uppercase: "Uppercase A–Z",
    lowercase: "Lowercase a–z",
    digits: "Digits 0–9",
    symbols: "Symbols !@#$%^&*",
    noLookalikes: "No lookalikes: 0 and O, 1, l and I",
    nothing: "No characters to use",
    noSets: "Select at least one character set.",
    failed: "The password was not made. Try again.",
    use: "Use in the form",
    used: "The new password is in the form",
    close: "Close",
  },
};
