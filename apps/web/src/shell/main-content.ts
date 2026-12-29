export const MAIN_ID = "main";

/** Where the keyboard goes on from after a jump past the header. */
export const focusMainContent = (options?: FocusOptions) =>
  document.getElementById(MAIN_ID)?.focus(options);
