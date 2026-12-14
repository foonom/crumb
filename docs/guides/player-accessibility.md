# Player layout and accessibility

The DOM player is designed for phones and keyboards without a separate mobile
build.

## Layout

- The root fills the viewport and clips overflow, so stories never introduce
  horizontal scrolling.
- Content uses `safe-area-inset-*` padding on the top, right, bottom, and left,
  keeping controls clear of notches and home indicators.
- Choice, continue, menu, save, and rewind controls are at least 44px tall.
- At `640px` and below the menu becomes a bottom sheet; above that it appears as
  a centered dialog.
- `settings.update({ textScale })` scales the player font between 0.85 and 1.5
  and stores the choice with the other settings.

## Keyboard and focus

- Arrow keys move between choice buttons; Enter and Space select.
- The menu button opens a dialog, focuses its first action, and traps Tab and
  Shift+Tab inside.
- Escape closes the menu or modal and returns focus to the control that opened
  it.
- Rewind confirmation starts on Cancel because the action discards later
  choices.

## End-to-end checks

Playwright covers 390x844 and 1280x720 viewports, touch targets, keyboard
navigation, menu focus trapping, save/load, text scaling, and axe scans for
serious or critical violations.

```sh
pnpm test:e2e
```

If Playwright's bundled browser is unavailable, point it at a local Chromium:

```sh
CRUMB_CHROMIUM=/usr/bin/chromium pnpm test:e2e
```
