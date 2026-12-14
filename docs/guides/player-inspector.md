# Dev inspector

`@crumb/player/inspector` is a development-only overlay for a live player. It
observes the session behind the player instead of keeping a parallel copy of
story state, so jumps, edits, and rewinds behave exactly like the real runtime.

## Mounting

Import the inspector from its own entry point and load its stylesheet next to
the player stylesheet:

```ts
import { createPlayer } from '@crumb/player';
import { createPlayerInspector } from '@crumb/player/inspector';
import '@crumb/player/styles.css';
import '@crumb/player/inspector.css';

const player = createPlayer({ story, mount });
const inspector = createPlayerInspector(player, { initiallyOpen: true });

// On teardown:
inspector.destroy();
```

`createPlayerInspector()` subscribes to the player so the overlay updates after
loads, jumps, and choices. `createInspector()` is the lower-level API for hosts
that replace sessions themselves; it takes `getSession`, `jump`, `rewindTo`,
`serialize`, `refresh`, and `subscribe` callbacks.

## Panels

- **State** — live variables with JSON editing, plus export, import, and reset
  to the story defaults. State edits also refresh the player surface.
- **Scenes** — every scene with visit counts, outgoing choice/goto edges,
  broken links, and unreachable scenes. Any scene can be jumped to.
- **Timeline** — retained choice entries with rewind buttons. With
  `rewind: "off"` the log stays visible but read-only.
- **Assets** — backgrounds, music, and sounds referenced by story commands,
  with their kind and first scene. File-level checks (missing, unused,
  oversized) arrive with the compiler asset index.
- **Backlog** — the entries the player is currently showing.
- **Console** — runtime errors captured by the inspector. Clear resets the
  list; errors from failed jumps, choices, and rewinds are captured
  automatically.

## Keyboard

Press `F2` or `Ctrl+Shift+I` to toggle the overlay. The hotkey is ignored while
typing in an input, textarea, select, or contenteditable element. Closing
returns focus to the toggle button.

## Dev API

Pass `devApi: true` (the default with `createPlayerInspector()`) to install the
agent/Playwright bridge:

```ts
window.__CRUMB__?.getState(); // StoryState: scene, pc, vars, visited, rng
window.__CRUMB__?.getTimeline();
window.__CRUMB__?.choose(0);
window.__CRUMB__?.rewindTo(12);
window.__CRUMB__?.jump('ending');
window.__CRUMB__?.exportSave();
```

`destroy()` removes the bridge only when it still points at that inspector, and
restores any previous `window.__CRUMB__` value.

## Production

The inspector is not exported from `@crumb/player`. It lives behind the
`@crumb/player/inspector` entry point and ships its own stylesheet, so importing
the player does not pull in the overlay, its panels, or `window.__CRUMB__`.
Keep the inspector import in a dev-only module or behind a build-time flag. The
player tests build a production bundle and assert that neither `__CRUMB__` nor
the inspector styles appear in it.
