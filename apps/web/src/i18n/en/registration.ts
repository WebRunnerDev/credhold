export const registration = {
  title: "Create an account",
  allowlist: "You need an address from the allowlist. The server admin keeps the list.",
  email: "Email",
  name: "Name (optional)",
  warning: "The master password cannot be recovered.",
  warningDetails:
    "It is not sent to the server, so neither the server nor its admin can reset it. If you forget it, you lose all your records.",
  masterPassword: "Master password",
  passwordHelp: "At least 12 characters. Four or five random words work well.",
  passwordGood: "Strong enough.",
  showPassword: "Show the master password",
  hidePassword: "Hide the master password",
  repeatedPassword: "Master password again",
  confirmWarning:
    "I understand: if I forget the master password, no one can restore access to my records",
  create: "Create an account",
  haveAccount: "Already have an account?",
  creating: "Creating the keys…",
  loading: "Loading the encryption…",
  retry: "Try again",
  faults: {
    email: {
      incomplete: "Enter the full address. Example: name@example.com",
      "too-long": "The address is too long. Use one of at most 256 characters.",
    },
    name: { "too-long": "The name is too long. Use at most 50 characters." },
    masterPassword: {
      "too-short": (length: number) => `Characters now: ${length}. Use at least 12.`,
      "easy-to-guess": "This password is easy to guess. Use four or five random words.",
    },
    repeatedPassword: "The passwords do not match. Enter the master password again.",
    isWarningConfirmed: "Confirm this to create an account.",
  },
  failures: {
    "email-not-allowed": {
      what: "This address is not on the allowlist.",
      next: "Ask the server admin to add it, or enter another address.",
    },
    "email-taken": {
      what: "There is already an account with this address.",
      next: "If your last attempt broke off without an answer, it did create the account, with the master password you had entered then. Sign in to it, or enter another address here.",
    },
    network: {
      what: "The account was not created.",
      next: "The server did not answer. What you entered is still in the form.",
    },
    "registration-unconfirmed": {
      what: "The account may have been created already.",
      next: "The connection broke off before the server confirmed it. Try again: if there is an account by now, the server will say so.",
    },
    "crypto-not-loaded": {
      what: "The encryption did not load.",
      next: "No account can be created without it. Check the connection and try again. What you entered is still in the form.",
    },
    "too-many-attempts": {
      what: "Too many attempts from your network.",
      next: "Wait two minutes and try again. What you entered is still in the form.",
    },
    server: {
      what: "The server could not create the account.",
      next: "Try again in a few minutes. If it keeps failing, tell the server admin.",
    },
    unexpected: {
      what: "The account was not created.",
      next: "Something went wrong in the browser. Try again, or use another browser.",
    },
  },
  created: {
    title: "The account is created",
    details: (email: string) => `You can sign in as ${email} with your master password.`,
    howTo: "In the apps",
    notHere:
      "This site creates and edits logins and notes. For the other types, and to fill in passwords, use an app: Credhold is compatible with Bitwarden clients.",
    steps: {
      open: "Open the browser extension, the desktop app or the phone app.",
      server: "Before you sign in, choose a self-hosted server and enter this server URL:",
      signIn: "Sign in with your email and master password.",
    },
  },
};
