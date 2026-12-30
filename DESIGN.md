---
version: alpha
name: Credhold
description: Dense password and secret manager interface for developers. Dark surfaces, monospace data, one acid-green accent, and short game-menu motion.
x-zsd:
  profile: "0.1"
  kind: project
  source:
    method: authored
    paths:
      - docs/design/brief.md
      - docs/design/mockup.html
    captured: 2026-12-29
  review:
    status: draft
  intent:
    audience: Developers and their friends who keep real passwords and secrets, organization administrators, and visitors of the demo server.
    primary-task: Find a record and copy a password or another field with the keyboard.
    character: The tool of an actual security company. Strict grid, dense lists, almost square corners, monospace service labels and data. Actions answer with short motion, a little like a game menu.
    density: compact
    theme: dark
    references:
      - "Marathon (2025) graphic identity: large service labels and flat color plates. No colors, fonts, or marks from it."
      - "Linear: density and keyboard operation."
      - "1Password and Bitwarden: only the layout with a list and a record view side by side."
  preferences:
    must-use:
      - One accent, acid yellow-green, only as a fill with dark text.
      - Monospace type for service labels and for data.
      - The dark mode as the primary mode and a light mode with the same states.
      - Russian and English interface text from two dictionaries.
      - Font files and all other assets from the project domain.
      - Real product screens and terminal text on the landing page.
      - A warning banner on each page of the demo server.
      - "Timestamps in the time zone of the browser, without seconds: 2026-12-21 18:42 in English, 21.12.2026 18:42 in Russian."
      - "Record list keys: Up, Down, Home, and End open another record, and one row is a stop of the Tab key. In the search, Down opens the first row and Enter opens the first match. Up on the first row goes back to the search."
    must-avoid:
      - Neon glow, glitch effects, scan lines.
      - Gradient blobs and glass surfaces.
      - Shadows.
      - Illustrations of locks, shields, or keys. Generated images. Stock photos.
      - Emoji as icons.
      - The yellow of Cyberpunk 2077 and direct quotes of game interfaces.
      - Large radii, pill shapes, the look of a friendly SaaS product.
      - A second accent color.
      - The blue of Bitwarden and its name or marks in the visual identity.
    preserve: []
  implementation:
    token-source: DESIGN.md
    component-sources: [apps/web/src/components/ui]
    style-sources: [packages/design/src/styles.css]
    font-assets: [packages/design/src/fonts.css]
    image-assets: []
    icon-assets: []
    checks: [design-check.config.json, packages/design/build/check.ts]
    shadcn-map:
      background: surface
      foreground: on-surface
      card: surface
      card-foreground: on-surface
      popover: surface-raised
      popover-foreground: on-surface
      primary: primary
      primary-foreground: on-primary
      secondary: surface-muted
      secondary-foreground: on-surface
      muted: surface-muted
      muted-foreground: on-surface-muted
      accent: surface-muted
      accent-foreground: on-surface
      destructive: error
      border: outline-variant
      input: outline
      ring: focus
  unresolved:
    - "Missing: pictogram and site icon."
    - "The focus color in the light mode is not the accent. The accent on light surfaces has a contrast of 1.17:1."
    - "Missing: keyboard shortcuts that go to the search and copy a field from any place."
    - "Missing: product screens for the landing page. Use terminal text until they exist."
    - "Missing: measured data from the reference interfaces."
  layout:
    viewport-min: 375px
    content-max: 1280px
    prose-max: 720px
    guest-max: 1440px
    nav-width: 240px
    list-width: 360px
    form-max: 400px
    record-form-max: 480px
    dialog-max: 480px
  background-field:
    pages: { home: dominant, sign-up: sparse, sign-in: sparse, unlock: sparse, others: none }
    characters: { content: random and never user input, typography: data-lg, color: outline-variant, cell: xl }
    plates: { size: large, color: surface-muted }
    density: less near text
  breakpoints:
    md: 768px
    lg: 1100px
  border:
    width-default: 1px
    width-icon: 1.5px
  elevation:
    scrim: "#000000B3"
  motion:
    duration-fast: 120ms
    duration-base: 180ms
    duration-slow: 280ms
    duration-max: 520ms
    stagger: 20ms
    easing-standard: "cubic-bezier(0.2, 0.8, 0.2, 1)"
    easing-plate: "cubic-bezier(0.6, 0, 0.3, 1)"
    properties: [transform, opacity, clip-path, background-color]
    technique: CSS and the Web Animations API, no library
    effects:
      hover: { target: control and row, effect: fill color changes, duration: fast }
      press: { target: control, effect: move-down, distance: 1px, duration: fast }
      select: { target: row marker and navigation marker, effect: move to the new item, duration: fast }
      create: { target: row, effect: plate crosses and uncovers, color: primary, duration: fast plus slow }
      delete: { target: row, effect: "plate covers, then the rows below close the gap", color: error, duration: fast then base }
      restore: { target: row, effect: "plate covers, then the rows below close the gap", color: primary, duration: fast then base }
      open-record: { target: fields, effect: "appear in sequence, stagger apart", distance: 12px, duration: base }
      reveal: { target: secret value, effect: plate crosses and uncovers, color: on-surface, duration: slow }
      copy: { target: result text, effect: moves up into the action, duration: base }
      generate: { target: characters, effect: "run, then stop from left to right", duration: slow }
      open-layer: { target: "dialog, menu, generator panel", effect: opens from the center line or an edge, duration: base }
      invalid: { target: field and message, effect: one sideways movement, distance: 6px, duration: base }
      sweep: { target: main action, effect: "plate crosses on hover and on keyboard focus, and stays as the hover fill", color: primary-hover, duration: base }
      open-page: { target: guest page, effect: "plates cross and uncover the title line by line, then the text, the action and the terminal block appear in sequence", color: on-surface, distance: 12px, duration: max }
      wipe: { target: "window, between home and sign-up", effect: "plate covers the old page and uncovers the new one", color: outline-variant, duration: fast plus slow }
      account-created: { target: page title, effect: plate crosses and uncovers, color: primary, duration: fast plus slow }
      run-field: { target: background characters, effect: "run, then stop from left to right, when the page opens", duration: max }
      touch-field: { target: background characters near the pointer, effect: change and return to their color, color: outline, duration: slow }
      unlock: { target: "navigation, list, record view", effect: "open in sequence, 80ms apart", duration: max }
  accessibility:
    target-min: "{spacing.control-height-touch}"
    focus-width: 2px
    focus-offset: 2px
    focus-color: "{colors.focus}"
  modes:
    light:
      colors:
        surface: "#F4F5EF"
        on-surface: "#12140E"
        surface-muted: "#E7E9DF"
        on-surface-muted: "#474B3F"
        surface-raised: "#FFFFFF"
        outline: "#6A6F60"
        outline-variant: "#CBCEC1"
        primary: "#C6F432"
        primary-hover: "#B3E31C"
        on-primary: "#12140E"
        focus: "#12140E"
        error: "#B42318"
        error-hover: "#912018"
        on-error: "#FFFFFF"
        warning: "#FFB020"
        on-warning: "#12140E"
        success: "#156B3C"
colors:
  surface: "#0D0E0C"
  on-surface: "#ECEEE6"
  surface-muted: "#171915"
  on-surface-muted: "#A9AD9F"
  surface-raised: "#20231D"
  outline: "#6B7062"
  outline-variant: "#2B2E27"
  primary: "#C6F432"
  primary-hover: "#D7FA66"
  on-primary: "#0D0E0C"
  focus: "#C6F432"
  error: "#FF6257"
  error-hover: "#FF8279"
  on-error: "#0D0E0C"
  warning: "#FFB020"
  on-warning: "#0D0E0C"
  success: "#35D28A"
typography:
  headline-2xl:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 100px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: -4px
  headline-xl:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 72px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: -2.5px
  headline-xl-narrow:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: -1px
  headline-lg:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0px
  body-lg:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: 0px
  body-md:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  label-md:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0px
  label-mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0.6px
  data-md:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  data-lg:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  section: 40px
  control-height: 36px
  control-height-touch: 44px
  row-height: 40px
  icon: 16px
rounded:
  none: 0px
  sm: 2px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-secondary:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-secondary-hover:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-danger-hover:
    backgroundColor: "{colors.error-hover}"
    textColor: "{colors.on-error}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  button-disabled:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  input-disabled:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
    height: "{spacing.row-height}"
  row-selected:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
    height: "{spacing.row-height}"
  nav-item:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  nav-item-hover:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  nav-item-active:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  secret:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.data-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  secret-once:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    typography: "{typography.data-lg}"
    rounded: "{rounded.sm}"
    padding: "{spacing.lg}"
  tag:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-mono}"
    rounded: "{rounded.none}"
    padding: "{spacing.xs}"
  code:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.on-surface}"
    typography: "{typography.data-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
  dialog:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xl}"
  skip-link:
    backgroundColor: "{colors.focus}"
    textColor: "{colors.surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
    height: "{spacing.control-height}"
  alert-error:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
  alert-warning:
    backgroundColor: "{colors.warning}"
    textColor: "{colors.on-warning}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
  alert-success:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.success}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
---

# Credhold

## Overview

The dark mode is primary. The light mode has the same states.

## Colors

- `surface`: Page, inputs, and list rows.
- `on-surface`: Primary text and underlined links.
- `surface-muted`: Hovered and selected rows, secondary actions, and secret fields.
- `on-surface-muted`: Secondary text, helper text, placeholders, and column headings.
- `surface-raised`: Dialogs, menus, and panels.
- `outline`: Boundary of controls, secret fields, dialogs, menus, and panels.
- `outline-variant`: Dividers and tag boundaries.
- `primary`: The accent. Use it only as a fill: main action, on-state controls, created record or account.
- `on-primary`: Text, icons, and the boundary on `primary` fills.
- `focus`: Focus outline, skip link, and marker of selected rows and navigation items.
- `error`: Error text, invalid boundaries, and destructive actions.
- `primary-hover`, `error-hover`: Hover state of these fills.
- `warning`: Warnings and the demo server banner.
- `on-error`, `on-warning`: Text on these fills.
- `success`: Text, icon, and boundary of a completed-action result.

Follow the system mode until the user selects a mode.

## Typography

- `headline-2xl`: Home headline from `x-zsd.breakpoints.lg`.
- `headline-xl`: Sign-up, sign-in, and unlock titles; home headline below `x-zsd.breakpoints.lg`.
- `headline-xl-narrow`: Both below `x-zsd.breakpoints.md`.
- `headline-lg`: Other page titles.
- `headline-md`: Section titles, dialog titles, and the record name in the record view.
- `body-lg`: Documentation text, and input text below `x-zsd.breakpoints.md`.
- `body-md`: Interface text, input text, and feedback.
- `label-md`: Action labels and field labels, in sentence case.
- `label-mono`: Short service labels in uppercase: record type, role, column heading.
- `data-md`: Passwords, tokens, secret references, identifiers, timestamps, and code.
- `data-lg`: Fingerprint phrase, one-time values, and secret inputs below `x-zsd.breakpoints.md`.

## Layout

Wrap labels and do not set a width from their length.
Shorten a long record name only in a row.

Use `xs` between a label and its helper text and `sm` between related items.
Use `md` inside controls, `lg` for page padding, `xl` between groups, and `section` between page regions.
Controls use `control-height` and list rows use `row-height`.

Forms use one column within `form-max`, or `record-form-max` for a record.

### Guest frame

Pages before sign-in have no navigation or dividers and stay within `guest-max`.
The header has the wordmark and one quiet button each for language and mode.
The footer has the source code, licenses, and compatibility text.

- Home: The headline, text, and main action are low on the left, the terminal block at the bottom right.
- Sign-up: The title and allowlist note are on the left, the form on the right.
- Below `x-zsd.breakpoints.lg`, use one column.

### Responsive behavior

From `x-zsd.breakpoints.lg`, show navigation, the list, and the record view side by side.
Navigation uses `nav-width` and the full height, with no header above the content. The list uses `list-width`.
Without a record list, show navigation and one content region.
Below `x-zsd.breakpoints.lg`, open navigation from a menu button.

Below `x-zsd.breakpoints.md`, show one pane: the list, then the record view with a back action.
There and for coarse pointers, controls and rows use `control-height-touch`.

Support `viewport-min` with no horizontal page scroll.
Put a wide table in a labeled scroll region.
Keep page content within `content-max` and documentation text within `prose-max`.

## Elevation & Depth

Do not use shadows.
A dialog is above `x-zsd.elevation.scrim`. Boundaries use `x-zsd.border.width-default`.

## Shapes

- `none`: Regions, rows, tags, and alerts.
- `sm`: Controls, dialogs, and panels.

## Components

### Button

Use `button-primary` for the one main action of a view.
Use `button-secondary` for other actions and `button-danger` for a destructive action.

- On hover and press, use `button-primary-hover`, `button-secondary-hover`, or `button-danger-hover`.
- During loading, keep the width, show a progress label, and prevent a second submission.
- Use `button-disabled` only when an action cannot run. State the reason beside it.
- An icon-only action is a `control-height` square with no fill.
- Home, sign-up, sign-in, and unlock main actions use `control-height-touch`.

### Input

Put a visible label above `input` and helper or error text below it.
Search, select, and multi-line fields use the same rules.

- An invalid value has an `error` boundary and a message with the correction.
- Keep the value during loading and after an error.
- Disabled and read-only fields use `input-disabled`. A read-only field stays focusable.
- A secret in a form uses `input` with `data-md` and a reveal action.
- A checkbox or switch in the on state uses `primary` with an `on-primary` mark.

### Row

Use `row` for records, members, tokens, and log entries.

- On hover, use `surface-muted`.
- Use `row-selected` with a `focus` marker, `xs` wide, on its leading edge.
- During loading, show still placeholder rows of the same height.
- For an empty list or a search with no match, state the cause and give the next action.
- For a load error, state what failed and give a retry action.

The record view uses the same rules.

### Nav

Put the wordmark at the top.
Navigation items run edge to edge.
Give the current item the marker of a selected row, also for assistive technology.
Put counts on the right in `data-md` and use `label-mono` for the folder heading.
Put the email, settings, and lock at the bottom.
In settings, the selected language or mode uses `surface-raised`, not `primary`.

### Secret

Use `secret` for a hidden value with reveal and copy actions.
A revealed value wraps at any character.
After a copy, show the result as text beside the action.

Use `secret-once` with a copy action for a value that the server shows one time.
State that it does not appear again, and show it in full.
Close the panel only after the user confirms the save.

Show the fingerprint phrase as five separate words above the confirm action.

### Tag

Use `tag` for a record type, a role, or a status.

### Code

Use `code` for code blocks and terminal text, each in its own scroll region.

### Dialog

Use `dialog` for confirmations and short forms within `x-zsd.layout.dialog-max`.
A destructive confirmation names the object and the result. Put the initial focus on the safe action.
Escape and a scrim click close a dialog, but not a `secret-once` panel.
Below `x-zsd.breakpoints.md`, the dialog fills the viewport.

### Skip link

Use `skip-link` as the first focusable item of each page, visible only with focus.

### Alert

Use `alert-error` for a failed task. State what failed, keep the user's work, and give a recovery action.

Use `alert-warning` for warnings and, on sign-up, above the master password field.
On the demo server, show it above each header. The user cannot close it.

Use `alert-success` with a `success` boundary when no place beside the action can show the result.
In an alert, links and the focus outline use the alert text color.

## Do's and Don'ts

- Do slow the user down before a permanent action.
- Do not use an item of `must-avoid`.
- Do not use the marks of Bitwarden. Use its name only in the text "compatible with Bitwarden clients".
- Do not show status with color only.
- Do not load assets from other domains.

## Motion

Use only `x-zsd.motion.effects`. A plate is a flat fill that crosses an object.

Requests and input never wait for motion. A new action stops it.
Animate only objects in view, without loops.
With reduced motion, change states immediately.

### Background field

Use `x-zsd.background-field` on guest pages. Crop it at the window edges.
Keep it away from text and forms. Hide it from assistive technology and pointers.

## Iconography

Icons use the `icon` size and `x-zsd.border.width-icon`. Give an icon-only control an accessible name and a tooltip.

## Imagery

The wordmark is the text `CREDHOLD` in uppercase.

## Accessibility

All functions operate from the keyboard.
Use the focus values of `x-zsd.accessibility`. Draw the outline inside rows and navigation items.
Connect each error message to its field.

Announce copy, save, and error results.
