# The Lighthouse at Crumb Point (JS example)

The release-quality JavaScript story required by milestone M2. It is a 10–15
minute visual novel with two opening branches, a trust variable that gates a
conditional choice, and a small lantern-restoration component that writes back
to story state. Backgrounds and audio are real assets resolved through the
player's `resolveAsset` hook; saves live in `localStorage` so they survive a
page reload.

## Run it

```sh
pnpm --filter @crumb/example-lighthouse-js dev
```

Open <http://127.0.0.1:4322>. In dev the inspector is available with `F2` or
`Ctrl+Shift+I`; it is dynamically imported and excluded from production builds.

```sh
pnpm --filter @crumb/example-lighthouse-js build
```

The production build lands in `examples/lighthouse-js/dist`. The story declares
`web`, `windows`, and `android` build targets and uses no platform-specific APIs,
so the same definition can be packaged by the platform tasks in M5.

## What it exercises

- `choose` with branch-specific scenes, and a `when` condition on `trust`.
- `set`, `run` handlers, `ifThen`, `goto`, and two endings.
- `bg`, `music`, `sfx`, `stopMusic`, and `show`.
- `custom('lantern')`, which mounts a DOM component, disables dialogue advance
  while it is open, and calls `ctx.done()` when the lamp is lit.
- `localStorage`-backed `SaveStore`, manual save/load, autosave, backlog, and
  choice rewind.

## Tests

- `examples/lighthouse-js/story.test.ts` runs transcripts for both branches,
  save/load/rewind, the low-trust ending, and the lantern component.
- `packages/player/e2e/lighthouse.spec.ts` plays the story in Chromium at phone
  and desktop viewports: audio unlock, conditional choices, component mounting,
  rewind and branch switch, save → reload → load → continue, and axe checks.

Run the browser suite from the repo root:

```sh
CRUMB_CHROMIUM=/usr/bin/chromium pnpm test:e2e
```

`CRUMB_CHROMIUM` is only needed when Playwright's bundled browser is not
installed; omit it after `pnpm exec playwright install chromium`.
