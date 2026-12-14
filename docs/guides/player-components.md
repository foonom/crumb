# Player assets and custom components

`createPlayer()` resolves story asset ids through a single host-supplied hook,
and mounts custom components registered on the story. Both are optional; a
story without them plays with the built-in dialogue UI.

## Asset resolution

Backgrounds, music, and SFX use short ids in the story:

```ts
defineStory({
  // ...
  scenes: { start: [bg('shore-night'), music('storm'), sfx('waves'), narrate('…')] },
});
```

Pass `resolveAsset` to map those ids to URLs. The same hook feeds the stage and
the audio manager, so one map covers all three channels:

```ts
const player = createPlayer({
  story,
  mount,
  resolveAsset: (asset) => new URL(`./assets/${asset}.webp`, import.meta.url).href,
});
```

`audioOptions.resolveAsset` overrides the hook for audio only. The stage applies
the resolved URL as the background image; sprites remain declarative
(`data-crumb-sprite`, `data-character`, `data-position`, `data-expression`) so
hosts can style them without the player loading images it does not own.

Bundlers that fingerprint assets can import them directly and return the emitted
URL:

```ts
import shore from './assets/shore-night.svg';

const urls: Record<string, string> = { 'shore-night': shore };

const player = createPlayer({
  story,
  mount,
  resolveAsset: (asset) => urls[asset] ?? asset,
});
```

## Custom components

A story registers components under `components` and emits a blocking command
with `custom(name, props)`:

```ts
defineStory({
  // ...
  components: {
    lantern: {
      render(props, ctx) {
        const panel = document.createElement('section');
        // Build UI from props and live ctx.vars.
        const button = document.createElement('button');
        button.textContent = 'Light it';
        button.addEventListener('click', () => {
          ctx.vars.lanternLit = true;
          ctx.done();
        });
        panel.append(button);
        return { element: panel, destroy: () => panel.remove() };
      },
    },
  },
  scenes: { lamp_room: [custom('lantern', { label: 'The lamp' }), narrate('Light spills out.')] },
});
```

The renderer mounts `instance.element` inside `.crumb-component`, hides the
dialogue and Continue button while the component is open, and calls
`instance.destroy()` when the story moves on or the player unmounts. Components
are trusted code bundled into the app; they do not receive platform APIs.

`ComponentContext` exposes:

- `vars` — the live, mutable story variables. Changes are saved with the story.
- `visited` — scene visit counts.
- `random()` / `chance(p)` — deterministic randomness backed by session RNG.
- `seen(scene)` — whether a scene was visited before, using the session.
- `done()` — continue after the component. Later calls are ignored, including
  calls from a component the story has already left.

Only one component is mounted at a time. Calling `ctx.done()` synchronously
during `render()` is supported; the component is destroyed and the next
presentation renders normally.

If a story names a component that is not registered (or a bare
`createDomRenderer()` has no context), the player shows a visible
"Custom component unavailable" panel and leaves Continue enabled so the story
can recover instead of trapping the reader.

See `examples/lighthouse-js/story/extensions.ts` for a component that mutates
state, enforces an interaction order, and calls `ctx.done()`.
