# The Lighthouse at Crumb Point (Markdown example)

The Markdown release example required by milestone M3. It is a direct port of
`examples/lighthouse-js`: the same story, config, assets, extension module, and
transcript tests, authored as `story/main.crumb.md`.

The Vite plugin compiles the `.crumb.md` import at transform time, merges the
frontmatter `extensions` module into the story, and provides hot updates while
the dev server is running.

## Run it

```sh
pnpm --filter @crumb/example-lighthouse-md dev
```

Open <http://127.0.0.1:4323>. In dev the inspector is available with `F2` or
`Ctrl+Shift+I`; it is dynamically imported and excluded from production builds.

```sh
pnpm --filter @crumb/example-lighthouse-md build
```

The production build lands in `examples/lighthouse-md/dist`. The story declares
`web`, `windows`, and `android` build targets and uses no platform-specific
APIs, so the same definition can be packaged by the platform tasks in M5.

## What it exercises

- YAML frontmatter with the same config values as the JS example.
- Scene headings with stable `{#scene-id}` anchors.
- Prose narration, `**Mara:**` dialogue, choices, and conditional choices.
- `::set`, `::run`, `::if`/`::else`/`::endif`, `::goto`, and two endings.
- `::bg`, `::music`, `::sfx`, `::stopMusic`, and `::show`.
- `::custom lantern`, which mounts the same DOM component as the JS example.
- `localStorage`-backed saves, autosave, backlog, and choice rewind.

## Tests

- `examples/lighthouse-md/story.test.ts` compiles the Markdown entry and runs
  the same transcripts as the JS example.
- `packages/compiler/src/equivalence.test.ts` proves both examples produce the
  same command graph after stripping source locations and normalizing
  conditions against representative story states.
