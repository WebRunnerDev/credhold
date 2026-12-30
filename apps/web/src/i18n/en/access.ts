export const access = {
  signIn: "Sign in",
  signInTitle: "Sign in",
  signingIn: "Signing in…",
  noAccount: "No account yet?",
  createAccount: "Create an account",
  email: "Email",
  masterPassword: "Master password",
  showPassword: "Show the master password",
  hidePassword: "Hide the master password",
  loading: "Loading the encryption…",
  opening: "Opening the vault…",
  retry: "Try again",
  locked: {
    title: "The vault is locked",
    headline: ["The vault", "is locked"],
    account: "Account:",
    idle: "It locked itself after 15 minutes without activity.",
    unlock: "Unlock",
    unlocking: "Unlocking…",
    draft:
      "Your unsaved changes are encrypted and come back after you unlock. If you sign out or close this tab, they are lost.",
    otherAccount: "To use another account, sign out first.",
  },
  lock: "Lock",
  signOut: "Sign out",
  notices: {
    "session-ended": {
      what: "The session has ended.",
      next: "Sign in again to open the vault.",
    },
    "server-not-told": {
      what: "You are signed out in this browser.",
      next: "The server did not answer, so it may list this device for up to 30 more days.",
    },
  },
  draft:
    "Your unsaved changes are encrypted and come back once you sign in to the same account in this tab.",
  faults: {
    email: "Enter the full address. Example: name@example.com",
    masterPassword: "Enter the master password.",
  },
  failures: {
    "wrong-email-or-password": {
      what: "Wrong email or master password.",
      next: "Check both, and also the keyboard layout and Caps Lock. A forgotten master password cannot be recovered.",
    },
    "wrong-master-password": {
      what: "Wrong master password.",
      next: "Check the keyboard layout and Caps Lock. A forgotten master password cannot be recovered.",
    },
    "second-factor-required": {
      what: "This account asks for a code from an authenticator.",
      next: "This site cannot take the code yet. Sign in from a compatible app.",
    },
    "too-many-attempts": {
      what: "Too many wrong attempts.",
      next: "Wait a minute and try again.",
    },
    network: {
      what: "The server did not answer.",
      next: "Check the connection and try again.",
    },
    "crypto-not-loaded": {
      what: "The encryption did not load.",
      next: "The vault cannot be opened without it. Check the connection and try again.",
    },
    "unreadable-account": {
      what: "The keys of the account cannot be read.",
      next: "The master password is right. Try a compatible app, and tell the server admin.",
    },
    server: {
      what: "The server could not do it.",
      next: "Try again in a few minutes. If it keeps failing, tell the server admin.",
    },
    unexpected: {
      what: "The vault did not open.",
      next: "Something went wrong in the browser. Try again, or use another browser.",
    },
  },
};
