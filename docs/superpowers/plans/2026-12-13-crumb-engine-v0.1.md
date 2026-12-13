# Crumb Interactive Story Engine — v0.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Crumb v0.1: a TypeScript interactive-fiction/visual-novel engine with JS/TS and Markdown authoring, a DOM player with choice-level rewind, a dev inspector, and one-command Tauri builds for web, Windows, and Android.

**Architecture:** A pnpm monorepo with a headless deterministic runtime (`@crumb/core`), a Markdown compiler (`@crumb/compiler`), a DOM player (`@crumb/player`), a CLI/build pipeline (`@crumb/cli`), and a headless test harness (`@crumb/testing`). JS stories execute trusted bundled code directly; Markdown compiles to the same command model using a small expression AST. Each story is built and shipped as its own app — there is no universal player, hosted gallery, or untrusted-code sandbox in v0.1.

**Tech Stack:** TypeScript strict, pnpm workspaces, Node 22+, Vite, Vitest, happy-dom, Playwright, Tauri 2, stable Rust, YAML frontmatter parsing, Markdown parsing, DOM/CSS rendering, GitHub Actions.

**Spec:** This document is both the v0.1 specification and the implementation plan.

---

## Global Constraints

- Choice-based stories only. No parser, no typed commands, no world model in v0.1.
- Per-story builds only. Story code is trusted and bundled. No universal player, UGC gallery, runtime sandbox, or remote story loading.
- JS/TS and Markdown are first-class authoring surfaces by public v0.1. Build JS first internally; Markdown lands before release.
- Markdown is a narrative subset: prose, dialogue, choices, variables, conditions, simple effects, staging, and named JS handlers. No loops, functions, or inline JS in Markdown.
- There is no standalone config file and no `crumb.toml`. JS stories are configured in `defineStory`; Markdown stories are configured in YAML frontmatter (`---`) at the top of the entry file. (`Cargo.toml` exists only inside the generated Tauri shell.)
- Player rewind is choice-level and on by default. Authors disable it with `rewind: 'off'` in JS or `rewind: "off"` in YAML.
- VN and reader presentations are player themes over one runtime. No voice acting in v0.1.
- Authoring is text-only. The inspector is a dev tool, never a story editor, and is stripped from production builds.
- Renderer is DOM/CSS. No canvas/WebGL in v0.1.
- v0.1 targets static web, Windows desktop, and Android APK. macOS/Linux and Play Store AAB are follow-ups.
- Saves and story-index files are versioned from day one.
- Tauri apps use bundled local assets, strict CSP, `withGlobalTauri: false`, and minimal capabilities.
- MIT license. Package name is Crumb. No backend, accounts, telemetry, or cloud saves.

## Review Focus

These are the failure modes most likely to bite a user; every one gets a test in the task that owns the code.

1. A Markdown choice targets a misspelled scene. `crumb check` must fail with file/line/column, a code, and a useful suggestion — never compile a dead link.
2. A player rewinds, takes a different branch, saves, reloads, and rewinds again. State, autosave, seen-text progress, and the choice timeline must stay consistent, with no old-future leakage.
3. Story JS calls `Math.random()` or `Date.now()`. Tests and rewind must stay deterministic; the engine exposes seeded `ctx.random()` and docs warn against ambient nondeterminism.
4. Android backgrounds the app mid-scene or during audio. Returning must preserve state, pause/resume audio correctly, and not lose the autosave; safe areas and the back button must behave.
5. A Markdown author writes malformed YAML frontmatter, an unknown key, a bad enum, or a variable with the wrong type. `crumb check` must point at the exact frontmatter line, not fail at runtime or silently fall back to defaults.

## Locked Decisions

| Area | Decision |
|---|---|
| Audience | Technically comfortable authors and AI agents first. Success: one polished 20–30 minute story shipped to web and Android from one project. |
| Narrative model | Choice-based IF/VN. Parser comes later, if ever. |
| Distribution | Per-story builds. No universal player or UGC platform in v0.1. |
| Authoring | JS/TS and Markdown, same command model. JS vertical slice first; Markdown before release. |
| Markdown scope | Narrative subset plus named JS handlers/custom components. No inline JS. |
| JS API | Declarative command arrays. JS conditions/effects are trusted functions. |
| Presentation | VN stage and reader mode as two themes over one runtime. |
| Rewind | Choice-level, default on, persisted in saves, config-disableable. |
| Inspector | Dev-only overlay with state editing, graph, log, jump, rewind, assets, hot reload. |
| Config | In-file only: `defineStory` for JS, YAML frontmatter for Markdown. No standalone config file. |
| Machine format | Versioned read-only `story.index.json` plus `crumb graph --json`; not executable. |
| Targets | Web, Windows desktop, Android APK. CI-generated builds. |
| Stack | TypeScript, pnpm, Vite, Vitest, Playwright, Tauri 2, DOM/CSS. |

## Repository Layout

```
crumb/
  package.json
  pnpm-workspace.yaml
  tsconfig.base.json
  biome.json
  vitest.config.ts
  packages/
    core/                 # types, defineStory, session, save, rewind, RNG
      src/
    compiler/             # YAML frontmatter, Markdown parser, expressions, index
      src/
    player/               # renderer, VN stage, reader mode, UI, inspector
      src/
    cli/                  # new/dev/check/test/graph/build/package/doctor
      src/
    testing/              # headless renderer, transcript runner, story tests
      src/
  templates/
    starter-if/
    starter-vn/
    tauri/
  examples/
    lighthouse-js/
    lighthouse-md/
  fixtures/
    lighthouse/
    expected/
  docs/
    format/
    guides/
  .github/workflows/
```

---

## 1. Format Specification

### 1.1 Story configuration

There is no standalone config file. A story has exactly one entry file, and that file carries its configuration:

- `story/main.ts` (or `.js`): config fields are passed to `defineStory`.
- `story/main.crumb.md`: config lives in YAML frontmatter delimited by `---`.

The CLI looks for `story/main.crumb.md` and `story/main.ts`. If both exist, it stops and asks for an explicit `--entry`; if neither exists, it reports `CRB009`. All commands accept `--entry <path>`. There is no `entry` config field because the entry file is the config carrier.

Shared config schema (flat keys, camelCase):

| Field | Required | Default | Meaning |
|---|---|---|---|
| `id` | yes | — | Stable machine ID, lowercase slug. |
| `title` | yes | — | Display title. |
| `start` | yes | — | Starting scene ID. |
| `version` | no | `0.1.0` | Story version, semver. |
| `vars` | no | `{}` | Initial variables; JSON-compatible values only. |
| `characters` | no | `{}` | Speaker metadata keyed by speaker ID. |
| `player` | no | see below | Presentation, rewind, and text behavior. |
| `build` | no | see below | Web/desktop/Android build settings. |
| `extensions` | no | none | Markdown only: path to a JS module exporting `handlers` and `components`. |
| `scenes` | JS only | — | Command arrays keyed by scene ID. |

Player defaults: `presentation: "vn"`, `rewind: "choices"`, `textSpeed: "normal"`, `autoAdvance: false`, `showUnavailableChoices: false`.

Build defaults: `targets: ["web"]`, `appId: "com.crumb.<id>"`. `crumb package` requires a valid reverse-DNS `appId`; the default is convenient for local builds, not store submission.

JS form:

```ts
export default defineStory({
  id: 'the-lighthouse',
  title: 'The Lighthouse',
  start: 'start',
  version: '0.1.0',
  vars: { trust: 0, hasKey: false, inventory: [] },
  characters: {
    mara: { name: 'Mara', color: '#d8a657' },
  },
  player: {
    presentation: 'vn',
    rewind: 'choices',
    textSpeed: 'normal',
    autoAdvance: false,
    showUnavailableChoices: false,
  },
  build: {
    targets: ['web', 'windows', 'android'],
    appId: 'com.example.lighthouse',
  },
  scenes: {
    start: [
      narrate('The light has been out for three days.'),
      say('mara', 'You came.'),
    ],
  },
});
```

Markdown form:

```md
---
id: the-lighthouse
title: The Lighthouse
start: start
version: 0.1.0
vars:
  trust: 0
  hasKey: false
  inventory: []
characters:
  mara:
    name: Mara
    color: "#d8a657"
player:
  presentation: vn
  rewind: "choices"
  textSpeed: normal
  autoAdvance: false
  showUnavailableChoices: false
build:
  targets: [web, windows, android]
  appId: com.example.lighthouse
extensions: story/extensions.ts  # optional
---
```

Rules:

- Unknown keys are errors, not warnings. There is no pass-through bag for arbitrary config.
- `id`, `title`, and `start` are required. `id` must match `^[a-z][a-z0-9-]*$`.
- `vars` values are JSON-compatible: string, number, boolean, null, array, object. Markdown expressions are type-checked against these inferred types.
- `characters` keys are speaker IDs used in Markdown or JS. `name` is the display name; `color` is optional.
- `player.presentation` selects the theme. `player.rewind` controls choice snapshots and rewind UI.
- `extensions` is a project-root-relative local module exporting `handlers` and `components`. It must stay inside the project; no remote modules.
- JS stories import and pass handler/component maps directly; they do not use the `extensions` path field.
- `crumb check` validates references, types, assets, and structure. `story.index.json` is emitted at build time with the resolved config.

### 1.2 YAML frontmatter rules

The entry Markdown file may begin with one YAML frontmatter block:

```md
---
id: the-lighthouse
title: The Lighthouse
start: start
vars:
  trust: 0
player:
  rewind: "choices"
---
The light has been out for three days.
```

- The opening `---` must be the first line (a UTF-8 BOM is tolerated). The block closes at the next line containing only `---`.
- Only the entry Markdown file may carry frontmatter. Other `.crumb.md` files are content-only in v0.1.
- Frontmatter is the authoritative config for a Markdown story. There is no base file to override; omitted optional fields fall back to engine defaults.
- The parser accepts a safe YAML subset: mappings, sequences, strings, numbers, booleans, and null. Anchors, aliases, merge keys, block scalars (`|`, `>`), custom tags, and multiple documents are rejected.
- Duplicate keys are errors. Unknown config keys, bad enum values, invalid `id`, and non-JSON variable values are errors.
- `rewind` and other enum values should be quoted (`rewind: "off"`) so they are never mistaken for booleans by a YAML parser.
- Diagnostics point at the frontmatter line and column: `CRB010` for malformed YAML, `CRB009` for schema errors.
- After the closing `---`, everything is Markdown. A later `---` is a thematic break, not frontmatter.
- v0.1 supports one entry Markdown file, so there is no multi-file frontmatter precedence problem. Multi-file scenes are a follow-up.

### 1.3 Markdown story syntax

File extension: `.crumb.md`. One entry file in v0.1.

```md
---
id: the-lighthouse
title: The Lighthouse
start: start
vars:
  trust: 0
  hasKey: false
characters:
  mara:
    name: Mara
player:
  presentation: vn
  rewind: "choices"
---
## start
The light has been out for three days.

**Mara:** You came.

- [Climb the stairs](stairs)
- [Ask about the light](ask) if trust >= 1
  ::set trust += 1

## stairs
::bg lighthouse-stairs
::music wind loop

**Mara:** Careful. The third step is rotten.

- [Keep climbing](top)
- [Go back](start)

## ask
::set hasKey = true

**Mara:** "No one has come in years."

::goto start
```

Syntax rules:

- `##` creates a scene. Heading text is the display name; ID is the slug (`start`, `the-stairs`). Explicit `{#scene-id}` overrides the slug.
- `#` is a document/part heading; it does not create a scene.
- Duplicate scene IDs are errors.
- Narration is any paragraph.
- Dialogue is a paragraph beginning with `**Speaker:**`. Speaker resolves by character ID first, then display name. Unknown speakers are warnings, rendered with the literal name.
- A contiguous Markdown list of link items is a choice group. Each item is `- [Label](scene-id)` with optional `if <expr>`. Unavailable choices are hidden by default (`player.showUnavailableChoices` can show them disabled).
- Directives are lines beginning with `::`. A directive indented under a choice item runs when that choice is selected.
- Inline Markdown is supported in narration, dialogue, and choice labels: emphasis, strong, inline code, external links.
- `{{ expression }}` interpolates a value into text. Output is HTML-escaped. Escape literal braces with `\{{`.
- HTML comments are ignored.
- Every scene must end in a choice, `::goto`, or `::end`, or it is a dead end (`CRB005`). Text after `::goto`/`::end` is unreachable (warning).
- No inline JS, loops, function definitions, or arbitrary code in Markdown.

Directive table for v0.1:

| Directive | Meaning |
|---|---|
| `::set name = expr` | Assign a variable. |
| `::set name += expr` | Numeric/string increment shorthand. |
| `::goto scene` | End scene and jump. |
| `::if expr` / `::else` / `::endif` | Conditional block around text/directives/choices. |
| `::bg asset [fade]` | Set background. |
| `::music asset [loop] [fade]` | Play background music. |
| `::sfx asset` | Play a sound effect. |
| `::stopMusic [fade]` | Stop background music. |
| `::show character [expression] [left\|center\|right] [fade]` | Show a character sprite. |
| `::hide character [fade]` | Hide a character sprite. |
| `::wait ms` | Pause presentation. |
| `::run handler` | Call a named JS handler. |
| `::end endingId` | End the story with an ending ID. |
| `::custom name { json }` | Emit a registered custom component command. |

Expression language:

- Literals: strings, numbers, `true`, `false`, `null`.
- Variables: top-level identifiers from story config.
- Operators: `+ - * / % == != < <= > >= && || !`, parentheses.
- Functions: `length(x)`, `contains(x, y)`, `visited("scene")`, `seen("scene")`, `chance(p)`.
- No property access or arbitrary calls in v0.1. Complex state goes through JS handlers/components.
- `visited`/`seen` are read-only. `chance` uses the session RNG, so tests and rewind are deterministic.
- Type errors are compile-time diagnostics. Runtime expression errors fail the scene with a clear diagnostic and save-export prompt.

### 1.4 JS/TS authoring API

```ts
import { defineStory, narrate, say, choose, set } from '@crumb/core';

export default defineStory({
  id: 'the-lighthouse',
  title: 'The Lighthouse',
  start: 'start',
  version: '0.1.0',
  vars: { trust: 0, hasKey: false },
  characters: { mara: { name: 'Mara' } },
  scenes: {
    start: [
      narrate('The light has been out for three days.'),
      say('mara', 'You came.'),
      choose([
        { text: 'Climb the stairs', to: 'stairs' },
        { text: 'Ask about the light', to: 'ask', when: s => s.vars.trust >= 1 },
      ]),
    ],
  },
});
```

Rules:

- `defineStory` returns a `StoryDefinition`. Scenes are arrays of command objects produced by helpers.
- JS conditions receive `StoryContext` (`vars`, `visited`, `random()`, `chance(p)`) and return a boolean. Effects mutate the context. `StoryState` is the serializable subset.
- JS state and effects may use arrays/objects; saves serialize JSON only. `Math.random`, `Date.now`, network calls, and other ambient side effects are discouraged; use `ctx.random()`/`ctx.chance()` for deterministic randomness.
- JS can register `handlers` and `components` in the story definition or an imported extensions file. Markdown uses the same registry by name.
- The JS API is not a VM: story code is bundled into the app and runs as trusted code. It cannot be loaded remotely in v0.1.
- A JS story can omit Markdown entirely. Its config is the `defineStory` object; there is no separate config file and no Markdown frontmatter in a JS-only project.

### 1.5 Extensions: handlers and components

`story/extensions.ts` (or inline in `defineStory`) exports both maps:

```ts
export const handlers = {
  giveKey(ctx) {
    ctx.vars.hasKey = true;
  },
};

export const components = {
  inventory: {
    render(props, ctx) {
      const el = document.createElement('div');
      // build UI from ctx.vars
      return { element: el, destroy: () => {} };
    },
  },
};
```

- `::run giveKey` calls `handlers.giveKey` with a context: `vars`, `set`, `goto`, `end`, `random`, `visited`, `showComponent`.
- Markdown stories load this module through the frontmatter `extensions: story/extensions.ts` path.
- `::custom inventory { }` emits a blocking component command. The renderer mounts it, and the component calls `ctx.done()` to continue. Headless tests can auto-complete or script it.
- Components are trusted code. They get no Tauri APIs; the player passes only engine state and DOM mount points.
- This is the v0.1 "game engine" escape hatch for inventories, maps, minigames, and custom dialogue widgets.

### 1.6 Story index and graph

`crumb build` emits `story.index.json`:

```json
{
  "formatVersion": 1,
  "story": { "id": "the-lighthouse", "title": "The Lighthouse", "start": "start", "version": "0.1.0" },
  "scenes": {
    "start": {
      "source": { "file": "story/main.crumb.md", "line": 10 },
      "commands": [
        { "type": "narrate", "text": "The light has been out for three days.", "source": { "file": "story/main.crumb.md", "line": 11 } },
        { "type": "choice", "options": [{ "text": "Climb the stairs", "to": "stairs", "condition": "trust >= 1" }] }
      ]
    }
  },
  "assets": ["lighthouse-stairs"],
  "characters": ["mara"]
}
```

- Read-only and versioned. It is not executable and does not serialize JS function bodies. JS conditions appear as labels/source strings where available.
- `crumb graph --json` emits a smaller graph view: scenes, edges, choice labels, conditions, assets, diagnostics.
- Agents use the index/graph for navigation and structural checks; the CLI remains the execution path.

### 1.7 Save data, timeline, and rewind

```ts
interface SaveData {
  formatVersion: 1;
  storyId: string;
  storyVersion: string;
  savedAt: string;
  state: {
    scene: string;
    pc: number;
    vars: Record<string, JsonValue>;
    visited: Record<string, number>;
    rng: { seed: number; counter: number };
  };
  stage: StageState;
  timeline: TimelineEntry[];
  backlog: BacklogEntry[];
}

interface TimelineEntry {
  id: number;
  kind: 'choice';
  scene: string;
  pc: number;
  state: SaveData['state'];
  stage: StageState;
  selected?: number;
}
```

- Rewind is choice-level. On reaching a choice, the session snapshots state before the choice and appends a timeline entry.
- Rewinding to an entry restores its state and stage, truncates later timeline/backlog entries, and re-presents that choice. The old future is discarded.
- Seen-text/read tracking is profile-level metadata, not story state. Rewind and load never erase what the player has already read.
- Autosave follows the rewind (the autosave slot reflects the restored state). Manual save slots are never overwritten by rewind.
- Timeline and backlog are capped (default 100 choices / 200 text entries); older entries remain visible in the backlog but cannot be rewound if their snapshot was dropped.
- `rewind: "off"` hides rewind UI and excludes the timeline from saves. Debug inspector rewind is separate and dev-only.
- Save stores pure JSON. Functions, DOM nodes, and components are never serialized. Stage state is snapshot data (background, music, sprites), so loading never replays story effects.
- Save storage is behind a `SaveStore` interface: IndexedDB on web, Tauri filesystem on desktop/Android.
- `formatVersion` mismatch is a hard error with export-save option. `storyVersion` mismatch warns; missing scenes/commands offer export-save rather than crashing.

---

## 2. Runtime Architecture

The runtime is headless and renderer-agnostic. The player, headless test harness, and inspector all drive the same session.

```ts
export interface StoryDefinition {
  id: string;
  title: string;
  start: string;
  version: string;
  vars: Record<string, JsonValue>;
  characters: Record<string, CharacterDef>;
  scenes: Record<string, Command[]>;
  player: PlayerConfig;
  build: BuildConfig;
  handlers?: Record<string, Handler>;
  components?: Record<string, ComponentDef>;
}

export interface StoryState {
  scene: string;
  pc: number;
  vars: Record<string, JsonValue>;
  visited: Record<string, number>;
  rng: { seed: number; counter: number };
}

export interface StageState {
  background: string | null;
  music: { asset: string; loop: boolean } | null;
  sprites: Record<string, {
    expression?: string;
    position: 'left' | 'center' | 'right';
  }>;
}

export interface StoryContext {
  vars: Record<string, JsonValue>;
  visited: Record<string, number>;
  random(): number;
  chance(p: number): boolean;
}

export type Presentation =
  | { kind: 'narrate'; id: string; text: string }
  | { kind: 'say'; id: string; speaker: string; text: string }
  | { kind: 'choice'; id: string; options: ChoiceOption[] }
  | { kind: 'component'; id: string; name: string; props: unknown }
  | { kind: 'end'; id: string; endingId: string };

export interface Session {
  start(): void;
  readonly current: Presentation | null;
  readonly state: StoryState;
  readonly stage: StageState;
  readonly timeline: TimelineEntry[];
  readonly backlog: BacklogEntry[];
  advance(): void;
  choose(index: number): void;
  rewindTo(timelineId: number): void;
  serialize(): SaveData;
}
```

Design rules:

- Instant commands (`set`, `bg`, `music`, `show`, `hide`, `wait`) update session/stage and notify subscribers. Blocking commands (`narrate`, `say`, `choice`, `component`, `end`) become `Presentation` and wait for `advance`/`choose`.
- The renderer never owns story state. It renders presentations and calls back into the session.
- The headless renderer records presentations and auto-advances text; transcript tests script choices and component completion.
- The inspector wraps/observes the same session; it does not maintain a parallel state.
- Conditional blocks compile to `if` commands that the runner evaluates against `StoryContext`.
- Runtime errors (invalid choice index, missing scene, expression failure) throw `CrumbRuntimeError` with code and context; the player shows a recovery screen with export-save and reload options.
- Determinism: all engine randomness uses the session RNG (`seed`, `counter`). Tests seed explicitly. `Math.random`/`Date.now` in story code are documented as unsafe for tests/rewind; a lint note and dev warning catch direct `Math.random()` calls where practical.
- Story state is pure JSON; stage state (background, music, sprites) is serializable presentation state stored in saves and timeline snapshots. Load and rewind restore the stage directly; they never replay story effects to reconstruct it.

## 3. Player and Inspector

### 3.1 Player surface

- `createPlayer({ story, mount, saveStore, progressStore, config })`.
- DOM/CSS renderer, no framework. One player package, two themes:
  - `vn`: stage with background, character sprites, dialogue box, choice buttons, transitions.
  - `reader`: prose-first layout with optional background wash, same commands and choices.
- UI surfaces: dialogue, choices, backlog, save/load menu, settings, auto/skip, rewind confirmation, ending screen.
- Text reveal: configurable speed, click/tap to complete, auto mode, skip-read.
- Audio: BGM/SFX with volumes, fades, first-gesture unlock. No voice in v0.1; the `say` model keeps a future voice field.
- Save/load: autosave, 12 slots, quick save, export/import JSON.
- Backlog: speaker/text entries, choice markers, rewind buttons.
- Rewind UI: any retained choice entry can be rewound to; confirmation dialog by default; old future truncates; seen flags persist.
- Mobile: safe-area insets, large touch targets, bottom-sheet menus, back button opens/closes menu, autosave on background, audio pause/resume.
- Accessibility: semantic buttons, focus trap in modals, ARIA live text, keyboard advance/choice navigation, reduced motion, text scaling, high-contrast theme, screen-reader labels.
- The player owns no authoring UI.

### 3.2 Inspector (dev only)

Enabled by `crumb dev`; stripped from production builds behind a build-time flag.

- **State**: live variables, edit values, reset/export/import state.
- **Scenes**: scene list, current scene/command, choice graph, broken links, unreachable scenes.
- **Timeline**: execution log, choice history, rewind-to-choice.
- **Assets**: missing, unused, oversized, preview.
- **Console**: parse/compile/runtime diagnostics, source links.
- **Actions**: jump to scene, rewind to command (dev-only deeper rewind), replay choice, reload with preserved state where compatible.
- **Hot reload**: preserve state when scene IDs/command shapes remain compatible; otherwise reset with a warning.
- **Agent/Playwright surface**: dev-only `window.__CRUMB__` with `getState()`, `getTimeline()`, `choose(index)`, `rewindTo(id)`, `jump(scene)`, `exportSave()`.

## 4. CLI, Packaging, and CI

### 4.1 CLI commands

| Command | Behavior |
|---|---|
| `crumb new <name> --template if\|vn` | Scaffold a story project from a template. |
| `crumb dev [--port]` | Vite dev server, hot reload, inspector, dev API. |
| `crumb check [--json]` | Parse, compile, validate structure/assets/vars; diagnostics. |
| `crumb test [--reporter json]` | Run Vitest story tests plus transcript tests. |
| `crumb graph [--json]` | Emit scene/choice graph for humans/agents. |
| `crumb build [--target web]` | Static web build plus `story.index.json`. |
| `crumb package [--target desktop\|android\|all]` | Build and wrap with Tauri. |
| `crumb doctor` | Check Node, pnpm, Rust, Java, Android SDK/NDK, env vars. |

Exit codes: `0` success, `1` diagnostics/test failures, `2` usage/toolchain error.

### 4.2 Web build

- Vite static output in `dist/`.
- Relative asset base so it works on itch.io, GitHub Pages, and local file hosting.
- No server routing requirement. No external CDN.
- `story.index.json` emitted alongside the build.
- `crumb build` fails on any error diagnostic; warnings do not fail by default (`--strict` upgrades warnings).

### 4.3 Tauri desktop and Android

- `templates/tauri` holds a minimal Tauri 2 shell. `crumb package` copies it into the story project, fills app ID/name/version/icons, and points it at `dist/`.
- Plugins: filesystem for saves/export, dialog for import/export, opener for external links. No network, shell, or remote-content plugins.
- Strict CSP; `withGlobalTauri: false`; capability scopes limited to app data and user-selected save files.
- Windows first: NSIS installer. macOS/Linux targets are follow-ups.
- Android: `tauri android init`/build, APK artifact. Handle safe areas, back button, audio unlock, lifecycle autosave, and orientation.
- `crumb doctor` reports missing toolchains with actionable setup links.
- CI:
  - `ci.yml`: install, lint, typecheck, unit tests, web build.
  - `e2e.yml`: Playwright on the web build.
  - `desktop.yml`: Windows runner, Tauri build, artifact.
  - `android.yml`: Ubuntu runner, JDK 17, Android SDK/NDK, Rust Android targets, debug APK artifact.
  - `release.yml`: tag-driven artifacts; signing secrets documented, not committed.

## 5. Agent DX and Testing

### 5.1 Diagnostics

Stable codes, e.g.:

- `CRB001` unknown scene target
- `CRB002` duplicate scene ID
- `CRB003` undefined variable
- `CRB004` expression type error
- `CRB005` dead-end scene
- `CRB006` unreachable scene
- `CRB007` missing asset
- `CRB008` invalid directive
- `CRB009` invalid story config
- `CRB010` malformed YAML frontmatter
- `CRB011` unknown handler/component
- `CRB012` nondeterministic API warning (`Math.random`, `Date.now` in story source)

Every diagnostic includes: severity, code, message, file, line, column, length, optional suggestion, optional docs URL. `--json` output is stable and versioned:

```json
{ "version": 1, "ok": false, "errors": [], "warnings": [] }
```

Structural checks are first-class: dead ends, unreachable scenes, missing endings, unknown targets, missing assets, undefined/never-used vars, duplicate IDs, unknown speakers, condition references to unwritten vars.

### 5.2 Story tests

- Vitest API: `testStory(story, async (play) => { ... })` with a headless session.
- Transcript format for agents:

```md
# lighthouse
> start
> expect "The light has been out"
> choose "Climb the stairs"
> expect "The stairs creak"
> set trust = 2
> choose "Ask about the light"
> expect "You came back"
> save autosave
> load autosave
> rewind 0
```

- `crumb test` runs both. JSON reporter emits pass/fail per step with source locations.
- Tests can assert state, choices, endings, saves, rewind, and component completion.
- No LLM inside the engine. Agents bring their own model and use `check`/`test`/`graph` as the feedback loop.

### 5.3 Docs and templates

- `crumb new` generates a story with a working scene, one choice, one variable, one asset note, and a transcript test.
- Generated `AGENTS.md`: commands, format cheat sheet, testing conventions, "do not edit generated files", "use stable scene IDs".
- `docs/llms.txt` / `docs/llms-full.txt` for agent context.
- Human docs: "Your first story in 10 minutes", format reference, VN guide, Android/desktop packaging, troubleshooting.
- One polished example story is part of the release, not an afterthought.

### 5.4 Test layers

- **Unit**: core runtime, save/rewind, RNG, compiler, expressions (Vitest).
- **Golden**: Markdown fixture -> command list and `story.index.json` snapshots.
- **Story**: headless transcript tests, including save/load/rewind.
- **E2E**: Playwright on web build, desktop and mobile viewports, keyboard, rewind, save/load, audio unlock, accessibility via axe.
- **Tauri smoke**: desktop build and Android APK build in CI; manual device checklist per release.
- **Determinism**: seeded transcripts and save/load/rewind matrix produce identical output.

---

## 6. Milestones and Tasks

M0–M2 are execution-ready. M3–M6 are scoped with acceptance criteria and get a task-level breakdown after the vertical slice review. Build the vertical slice first; do not start with the Markdown compiler.

### M0 — Foundation and spikes (week 1)

#### Task 0.1: Monorepo bootstrap

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `vitest.config.ts`
- Create: `packages/core/package.json`, `packages/compiler/package.json`, `packages/player/package.json`, `packages/cli/package.json`, `packages/testing/package.json`
- Create: `.github/workflows/ci.yml`
- Test: `packages/core/src/smoke.test.ts`

**Interfaces:**
- Produces: workspace scripts `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`; package names `@crumb/core`, `@crumb/compiler`, `@crumb/player`, `@crumb/cli`, `@crumb/testing`.

- [ ] **Step 1:** Create the pnpm workspace, strict TypeScript base config, Biome, and Vitest.
- [ ] **Step 2:** Add a smoke test asserting `1 + 1 === 2`.
- [ ] **Step 3:** Run `pnpm install && pnpm test`; verify the smoke test passes.
- [ ] **Step 4:** Add CI running install, lint, typecheck, test, and package builds.
- [ ] **Step 5:** Commit.

**Acceptance:** CI is green; every package builds; no source code beyond the smoke test.

#### Task 0.2: Tauri 2 desktop and Android spike

**Files:**
- Create: `apps/spike/index.html`, `apps/spike/src/main.ts`, `apps/spike/src/styles.css`
- Create: `apps/spike/src-tauri/tauri.conf.json`, `apps/spike/src-tauri/Cargo.toml`, `apps/spike/src-tauri/src/main.rs`
- Create: `.github/workflows/spike-android.yml`
- Create: `docs/guides/tauri-setup.md`

**Interfaces:**
- Produces: a known-good Tauri 2 project shape and CI recipe reused by `templates/tauri`; documented Android/Windows prerequisites.

- [ ] **Step 1:** Build a Vite page with text, a button, an audio element, safe-area CSS, and a fullscreen toggle.
- [ ] **Step 2:** Add Tauri 2 desktop config and build on the host.
- [ ] **Step 3:** Add Android init/build; produce a debug APK in CI.
- [ ] **Step 4:** Run the same page on Windows and an Android device/emulator; record audio, back-button, safe-area, and lifecycle behavior in the setup guide.
- [ ] **Step 5:** Commit.

**Acceptance:** Desktop build and Android debug APK artifacts exist; the guide names exact toolchain versions and env vars; any WebView quirks are written down.

#### Task 0.3: Format fixtures and expected output

**Files:**
- Create: `fixtures/lighthouse/main.crumb.md`
- Create: `fixtures/lighthouse/story.ts`
- Create: `fixtures/lighthouse/extensions.ts`
- Create: `fixtures/expected/commands.json`
- Create: `fixtures/expected/story.index.json`

**Interfaces:**
- Produces: canonical fixtures covering every v0.1 format feature; golden files consumed by compiler tests in M3.

- [ ] **Step 1:** Author the Markdown fixture with YAML frontmatter, two scenes, dialogue, narration, two choices, one condition, `::set`, `::goto`, `::bg`, `::music`, `::run`, and an extension file.
- [ ] **Step 2:** Author the equivalent JS fixture.
- [ ] **Step 3:** Hand-write expected commands and index JSON; keep IDs/source lines stable.
- [ ] **Step 4:** Review fixtures against the format spec; fix any ambiguity before coding the parser.
- [ ] **Step 5:** Commit.

**Acceptance:** Fixtures exercise every directive, expression operator, frontmatter rule, and save/rewind-relevant command in the spec.

#### Task 0.4: Core public types

**Files:**
- Create: `packages/core/src/types.ts`
- Create: `packages/core/src/index.ts`
- Test: `packages/core/src/types.test-d.ts`

**Interfaces:**
- Produces: `StoryConfig`, `StoryDefinition`, `Command`, `Condition`, `Effect`, `StoryState`, `StoryContext`, `StageState`, `ChoiceOption`, `ExpressionNode`, `Presentation`, `SaveData`, `TimelineEntry`, `PlayerConfig`, `BuildConfig`, `Diagnostic`, `StoryIndex`, `CharacterDef`, `Handler`, `ComponentDef`.
- Consumes: nothing.

- [ ] **Step 1:** Define the public types exactly as used in later tasks (scene/command model, condition/effect signatures, save schema, diagnostics).
- [ ] **Step 2:** Add type tests asserting valid definitions compile and invalid ones fail (`@ts-expect-error`).
- [ ] **Step 3:** Run `pnpm typecheck`; verify pass.
- [ ] **Step 4:** Commit.

**Acceptance:** Types are stable enough for M1 tasks; no runtime behavior yet.

### M1 — Core runtime (weeks 2–3)

#### Task 1.1: Story builder and static validation

**Files:**
- Create: `packages/core/src/story.ts`
- Create: `packages/core/src/validate.ts`
- Test: `packages/core/src/story.test.ts`

**Interfaces:**
- Produces: `defineStory(config: StoryConfig): StoryDefinition`; `validateStory(story: StoryDefinition): Diagnostic[]`.
- Consumes: Task 0.4 types.

- [ ] **Step 1:** Write failing tests:
  - duplicate scene IDs -> `CRB002`
  - missing `start` -> `CRB003`
  - choice target missing -> `CRB001`
  - dead-end scene -> `CRB005`
  - unreachable scene -> `CRB006`
- [ ] **Step 2:** Run tests; verify failure.
- [ ] **Step 3:** Implement `defineStory` normalization and `validateStory` graph checks.
- [ ] **Step 4:** Run tests; verify pass.
- [ ] **Step 5:** Commit.

**Acceptance:** A bad story cannot compile silently; diagnostics carry scene/source context where available.

#### Task 1.2: Session and presentation loop

**Files:**
- Create: `packages/core/src/session.ts`
- Create: `packages/core/src/runner.ts`
- Test: `packages/core/src/session.test.ts`

**Interfaces:**
- Produces: `createSession(story: StoryDefinition, options?: SessionOptions): Session`; `Session.start/advance/choose/rewindTo/serialize`; `Presentation` events; `subscribe(listener)`.
- Consumes: Task 1.1.

- [ ] **Step 1:** Write failing tests for narration -> dialogue -> end, and for instant stage commands not blocking.
- [ ] **Step 2:** Implement scene/PC traversal and the presentation queue.
- [ ] **Step 3:** Implement `advance()` and `choose()` stubs; verify the basic loop passes.
- [ ] **Step 4:** Commit.

**Acceptance:** Headless session can play a linear story to an ending; stage commands update `session.stage` without waiting.

#### Task 1.3: Variables, conditions, and effects

**Files:**
- Create: `packages/core/src/state.ts`
- Create: `packages/core/src/conditions.ts`
- Test: `packages/core/src/conditions.test.ts`

**Interfaces:**
- Produces: state creation/cloning; `set(name, value)`, `set(name, fn)`, `evaluate(Condition | ExpressionNode, ctx: StoryContext)`; runtime `CRB003`/`CRB004` errors.
- Consumes: Task 1.2.

- [ ] **Step 1:** Write failing tests for assignment, increment, boolean conditions, and undefined variable access.
- [ ] **Step 2:** Implement scalar/array/object state handling and JS function conditions/effects.
- [ ] **Step 3:** Add expression AST evaluation stubs for Markdown; wire `evaluate`.
- [ ] **Step 4:** Run tests; verify pass.
- [ ] **Step 5:** Commit.

**Acceptance:** Conditions and effects behave identically whether built from JS or a Markdown expression.

#### Task 1.4: Choices, goto, endings

**Files:**
- Test: `packages/core/src/choices.test.ts`
- Modify: `packages/core/src/session.ts`

**Interfaces:**
- Consumes: Tasks 1.2–1.3.
- Produces: choice visibility filtering, selected-choice effects, goto, end; invalid index throws `CrumbRuntimeError`.

- [ ] **Step 1:** Write failing tests for visible/hidden choices, choice effects, goto, and ending.
- [ ] **Step 2:** Implement choice presentation and selection.
- [ ] **Step 3:** Verify hidden choices cannot be selected and invalid indices fail clearly.
- [ ] **Step 4:** Commit.

**Acceptance:** Branching story plays correctly; ending emits `{ kind: 'end' }`.

#### Task 1.5: History, visited, and read progress

**Files:**
- Create: `packages/core/src/history.ts`
- Create: `packages/core/src/progress.ts`
- Test: `packages/core/src/history.test.ts`

**Interfaces:**
- Produces: `BacklogEntry`, visited counts, `ProgressStore` interface (`isSeen`, `markSeen`, `reset`); backlog cap.
- Consumes: Task 1.2.

- [ ] **Step 1:** Write failing tests for backlog order, text caps, visited counts, and seen tracking surviving rewind.
- [ ] **Step 2:** Implement backlog/visited in session and a memory progress store.
- [ ] **Step 3:** Verify `seen` is not part of rewindable state.
- [ ] **Step 4:** Commit.

**Acceptance:** Rewind restores story state but not read progress; backlog truncates with rewind.

#### Task 1.6: Seeded RNG

**Files:**
- Create: `packages/core/src/rng.ts`
- Test: `packages/core/src/rng.test.ts`

**Interfaces:**
- Produces: `createRng(seed)`, `random()`, `chance(p)`, serialize/restore `{ seed, counter }`.
- Consumes: Task 0.4.

- [ ] **Step 1:** Write failing tests for deterministic sequences and save/restore.
- [ ] **Step 2:** Implement a small seeded PRNG (e.g. mulberry32) and counter.
- [ ] **Step 3:** Verify two sessions with the same seed produce identical results.
- [ ] **Step 4:** Commit.

**Acceptance:** `chance`/`random` are reproducible across save/load/rewind.

#### Task 1.7: Save and load

**Files:**
- Create: `packages/core/src/save.ts`
- Create: `packages/core/src/save-schema.ts`
- Test: `packages/core/src/save.test.ts`

**Interfaces:**
- Produces: `serializeSave(session): SaveData`, `loadSession(story, save, options): Session`, `validateSave(data): Diagnostic[]`, `SaveStore` interface.
- Consumes: Tasks 1.2–1.6.

- [ ] **Step 1:** Write failing tests for round-trip state, version mismatch, story ID mismatch, and missing scene.
- [ ] **Step 2:** Implement serialization/deserialization and validation.
- [ ] **Step 3:** Verify save/load at each choice reproduces the same presentation.
- [ ] **Step 4:** Commit.

**Acceptance:** JSON save round-trips exactly; invalid saves fail with export-save guidance.

#### Task 1.8: Choice timeline and rewind

**Files:**
- Create: `packages/core/src/timeline.ts`
- Test: `packages/core/src/rewind.test.ts`

**Interfaces:**
- Produces: timeline snapshots before choices, `rewindTo(id)`, truncation of later entries, autosave-hook callback, config `rewind: 'choices' | 'off'`.
- Consumes: Tasks 1.7 and 1.5.

- [ ] **Step 1:** Write failing tests: rewind restores vars/scene/PC and stage; future choices disappear; seen flags persist; `rewind: "off"` records no timeline.
- [ ] **Step 2:** Implement snapshots at choice presentation and restore/truncate.
- [ ] **Step 3:** Add timeline cap behavior and saved-timeline round-trip.
- [ ] **Step 4:** Verify rewind after load and after taking a different branch.
- [ ] **Step 5:** Commit.

**Acceptance:** Rewind matrix passes: rewind -> choose differently -> save -> load -> rewind again.

#### Task 1.9: Headless renderer and transcript tests

**Files:**
- Create: `packages/testing/src/headless.ts`
- Create: `packages/testing/src/transcript.ts`
- Test: `packages/testing/src/transcript.test.ts`

**Interfaces:**
- Produces: `createHeadlessSession(story)`, `runTranscript(story, text)`, `testStory(story, fn)`.
- Consumes: Task 1.8.

- [ ] **Step 1:** Write failing tests for `expect`, `choose`, `set`, `save`, `load`, and `rewind` transcript commands.
- [ ] **Step 2:** Implement the headless renderer and parser for the transcript format.
- [ ] **Step 3:** Verify failures report the step, expected text, and actual presentation.
- [ ] **Step 4:** Commit.

**Acceptance:** An agent can write a plain-text transcript and get a precise pass/fail result.

### M2 — Player and inspector (weeks 3–5)

#### Task 2.1: Player shell and renderer boundary

**Files:**
- Create: `packages/player/src/player.ts`
- Create: `packages/player/src/renderer.ts`
- Create: `packages/player/src/styles.css`
- Create: `packages/player/src/index.ts`
- Test: `packages/player/src/player.test.ts`

**Interfaces:**
- Produces: `createPlayer({ story, mount, saveStore, progressStore, config })`; renderer methods for presentation, stage, choices, backlog, modals.
- Consumes: `@crumb/core` session.

- [ ] **Step 1:** Write a failing happy-dom test that mounts the player, sees narration, advances, and reaches a choice.
- [ ] **Step 2:** Implement the player shell, session subscription, and cleanup.
- [ ] **Step 3:** Verify unmount removes listeners and timers.
- [ ] **Step 4:** Commit.

**Acceptance:** Player hosts a session and renders basic presentations without story-specific code.

#### Task 2.2: Text, dialogue, and choices

**Files:**
- Create: `packages/player/src/ui/dialogue.ts`
- Create: `packages/player/src/ui/choices.ts`
- Create: `packages/player/src/ui/text-reveal.ts`
- Test: `packages/player/src/ui/dialogue.test.ts`

**Interfaces:**
- Consumes: Task 2.1.
- Produces: text reveal with click-to-complete, speaker display, choice buttons with keyboard navigation.

- [ ] **Step 1:** Write failing tests for reveal completion, advance gating, speaker label, and choice selection.
- [ ] **Step 2:** Implement dialogue/choice components.
- [ ] **Step 3:** Verify keyboard (Space/Enter, arrow keys) and ARIA labels.
- [ ] **Step 4:** Commit.

**Acceptance:** Text/dialogue/choices are playable and accessible without stage assets.

#### Task 2.3: VN stage

**Files:**
- Create: `packages/player/src/stage/stage.ts`
- Create: `packages/player/src/stage/sprites.ts`
- Create: `packages/player/src/stage/transitions.ts`
- Test: `packages/player/src/stage/stage.test.ts`

**Interfaces:**
- Consumes: Task 2.1.
- Produces: background layer, sprite slots (`left|center|right`), show/hide/expression, CSS transitions, reader-mode degradation.

- [ ] **Step 1:** Write failing tests for background changes, sprite show/hide, and reader mode ignoring sprites.
- [ ] **Step 2:** Implement layers and transitions.
- [ ] **Step 3:** Verify reduced-motion mode removes transitions.
- [ ] **Step 4:** Commit.

**Acceptance:** VN scene renders background and up to three sprites; reader theme remains readable.

#### Task 2.4: Audio, settings, auto/skip

**Files:**
- Create: `packages/player/src/audio.ts`
- Create: `packages/player/src/settings.ts`
- Test: `packages/player/src/audio.test.ts`

**Interfaces:**
- Consumes: Task 2.1.
- Produces: BGM/SFX manager, volume settings, first-gesture unlock, auto mode, skip-read mode, settings persistence.

- [ ] **Step 1:** Write failing tests with mocked audio for play/stop/fade and volume persistence.
- [ ] **Step 2:** Implement audio and settings.
- [ ] **Step 3:** Verify auto/skip use session/progress state correctly.
- [ ] **Step 4:** Commit.

**Acceptance:** BGM/SFX play and persist settings; mobile unlock path documented/tested.

#### Task 2.5: Save/load, backlog, and rewind UI

**Files:**
- Create: `packages/player/src/ui/save-menu.ts`
- Create: `packages/player/src/ui/backlog.ts`
- Create: `packages/player/src/ui/rewind-dialog.ts`
- Test: `packages/player/src/ui/save-menu.test.ts`

**Interfaces:**
- Consumes: Task 1.8, Task 2.1.
- Produces: slot list, save/load/delete, export/import, backlog with rewind buttons, confirmation, autosave display.

- [ ] **Step 1:** Write failing tests for save round-trip through a memory store, backlog rendering, rewind confirmation, and disabled rewind config.
- [ ] **Step 2:** Implement the UI and storage adapters.
- [ ] **Step 3:** Verify manual saves survive rewind and autosave follows it.
- [ ] **Step 4:** Commit.

**Acceptance:** Player-facing rewind works across save/load; `rewind: "off"` hides it cleanly.

#### Task 2.6: Responsive layout and accessibility

**Files:**
- Modify: `packages/player/src/styles.css`
- Create: `packages/player/src/ui/menu.ts`
- Test: `packages/player/e2e/mobile.spec.ts`

**Interfaces:**
- Consumes: Tasks 2.1–2.5.
- Produces: safe-area layout, touch targets, bottom-sheet menu, focus management, text scaling.

- [ ] **Step 1:** Write failing Playwright tests at 390x844 and 1280x720 viewports.
- [ ] **Step 2:** Implement responsive layout and modal focus traps.
- [ ] **Step 3:** Run axe accessibility checks; fix violations.
- [ ] **Step 4:** Commit.

**Acceptance:** Playable by touch and keyboard; no horizontal scroll; accessible names on controls.

#### Task 2.7: Inspector

**Files:**
- Create: `packages/player/src/inspector/inspector.ts`
- Create: `packages/player/src/inspector/panels.ts`
- Create: `packages/player/src/inspector/dev-api.ts`
- Test: `packages/player/src/inspector/inspector.test.ts`

**Interfaces:**
- Consumes: Tasks 1.8, 2.1.
- Produces: dev-only overlay, state edit, scene graph, timeline log, jump, rewind, asset list, `window.__CRUMB__`.

- [ ] **Step 1:** Write failing tests for toggling, state edit, jump, rewind, and dev API.
- [ ] **Step 2:** Implement inspector panels and subscriptions.
- [ ] **Step 3:** Verify production build excludes the inspector and dev API.
- [ ] **Step 4:** Commit.

**Acceptance:** Inspector is useful without being an editor; no inspector code in production bundles.

#### Task 2.8: JS vertical slice and end-to-end test

**Files:**
- Create: `examples/lighthouse-js/story/main.ts`, `story/extensions.ts`, `assets/`
- Create: `examples/lighthouse-js/story.test.ts`
- Create: `packages/player/e2e/lighthouse.spec.ts`

**Interfaces:**
- Consumes: all M1/M2.
- Produces: the release-quality JS example and the vertical-slice acceptance test.

- [ ] **Step 1:** Write a 10–15 minute story with two branches, one variable, one conditional choice, background, music, and one custom component.
- [ ] **Step 2:** Add transcript tests for both branches and save/load/rewind.
- [ ] **Step 3:** Add Playwright test: play, rewind, choose differently, save, reload, load, continue.
- [ ] **Step 4:** Run on mobile viewport and desktop; verify audio unlock and accessibility.
- [ ] **Step 5:** Commit.

**Acceptance:** The vertical slice is genuinely playable on web; the same story is ready to package for desktop/Android.

### M3 — Markdown compiler (weeks 5–7)

The compiler is a pure function: text/config in, `StoryDefinition` + diagnostics + index out. It does not execute story code or touch the DOM.

#### Task 3.1: YAML frontmatter and story config

**Files:**
- Create: `packages/compiler/src/config.ts`
- Create: `packages/compiler/src/frontmatter.ts`
- Test: `packages/compiler/src/config.test.ts`

**Interfaces:**
- Produces: `parseFrontmatter(source): FrontmatterResult` with `{ data, body, lineOffset, locate(path), diagnostics }`; `validateStoryConfig(result: FrontmatterResult): { config: StoryConfig; diagnostics: Diagnostic[] }`; `DEFAULT_STORY_CONFIG`.
- Consumes: `@crumb/core` types, a YAML 1.2 parser configured for strict JSON-compatible data.

- [ ] **Step 1:** Write failing tests for required fields, unknown keys, bad enums, malformed YAML, duplicate keys, anchors/aliases, block scalars, and variable type inference.
- [ ] **Step 2:** Implement frontmatter extraction and schema validation with defaults. There is no base config merge.
- [ ] **Step 3:** Verify malformed YAML produces `CRB010` and schema violations produce `CRB009`, each with frontmatter line/column.
- [ ] **Step 4:** Commit.

**Acceptance:** Markdown frontmatter resolves to one deterministic `StoryConfig` with precise diagnostics; no standalone config file is read.

#### Task 3.2: Markdown scene and prose extraction

**Files:**
- Create: `packages/compiler/src/markdown/parse.ts`
- Create: `packages/compiler/src/markdown/scenes.ts`
- Create: `packages/compiler/src/markdown/dialogue.ts`
- Test: `packages/compiler/src/markdown/scenes.test.ts`

**Interfaces:**
- Produces: Markdown AST -> scene list with source positions; scene IDs from heading slugs or `{#id}`; narration/dialogue commands; inline Markdown preserved.
- Consumes: Task 3.1.

- [ ] **Step 1:** Write failing tests for headings, duplicate IDs, dialogue, narration, inline emphasis, interpolation, and source lines after YAML frontmatter.
- [ ] **Step 2:** Implement scene extraction and prose compilation, preserving the body's original line offset.
- [ ] **Step 3:** Verify unknown speakers warn but render; source positions point at the right lines.
- [ ] **Step 4:** Commit.

**Acceptance:** Prose-only fixtures compile to expected narrate/say commands.

#### Task 3.3: Choices, conditions, and directives

**Files:**
- Create: `packages/compiler/src/markdown/choices.ts`
- Create: `packages/compiler/src/markdown/directives.ts`
- Test: `packages/compiler/src/markdown/choices.test.ts`

**Interfaces:**
- Produces: choice groups, `if` conditions, per-choice effects, directive commands (`set`, `goto`, `bg`, `music`, `sfx`, `stopMusic`, `show`, `hide`, `wait`, `run`, `end`, `custom`), conditional blocks.
- Consumes: Task 3.2.

- [ ] **Step 1:** Write failing tests for choice targets, nested effects, hidden choices, every directive, and invalid structure.
- [ ] **Step 2:** Implement choice/directive compilation.
- [ ] **Step 3:** Verify every directive maps to the JS helper's command shape.
- [ ] **Step 4:** Commit.

**Acceptance:** Markdown and JS fixtures produce the same command lists for equivalent stories.

#### Task 3.4: Expression parser, evaluator, and type checks

**Files:**
- Create: `packages/compiler/src/expressions/parser.ts`
- Create: `packages/compiler/src/expressions/evaluate.ts`
- Create: `packages/compiler/src/expressions/types.ts`
- Test: `packages/compiler/src/expressions/parser.test.ts`

**Interfaces:**
- Produces: `parseExpression(text, source): ExpressionNode`; `evaluateExpression(node, state): JsonValue`; type diagnostics `CRB003`/`CRB004`.
- Consumes: Task 3.1 vars schema, `@crumb/core` evaluator.

- [ ] **Step 1:** Write failing tests for precedence, booleans, comparisons, string concat, `length`, `contains`, `visited`, `seen`, `chance`, undefined vars, and type errors.
- [ ] **Step 2:** Implement Pratt parser and evaluator; reject property access/arbitrary calls.
- [ ] **Step 3:** Verify deterministic `chance` uses the session RNG.
- [ ] **Step 4:** Commit.

**Acceptance:** Expression diagnostics point at the exact token; runtime and compiler use the same AST semantics.

#### Task 3.5: Source maps, diagnostics, and structural lint

**Files:**
- Create: `packages/compiler/src/diagnostics.ts`
- Create: `packages/compiler/src/lint.ts`
- Test: `packages/compiler/src/lint.test.ts`

**Interfaces:**
- Produces: stable `Diagnostic` construction; dead-end/unreachable/missing-ending/unused-var checks; `story.index.json` builder.
- Consumes: Tasks 3.2–3.4.

- [ ] **Step 1:** Write failing tests for each code `CRB001`–`CRB012` (including a source scan warning for direct `Math.random`/`Date.now`) and for source line/column accuracy.
- [ ] **Step 2:** Implement structural lint and index generation.
- [ ] **Step 3:** Verify `--json` output is stable and machine-readable.
- [ ] **Step 4:** Commit.

**Acceptance:** An agent can correct errors from JSON alone; no diagnostic lacks a source location when one exists.

#### Task 3.6: Vite plugin and hot reload

**Files:**
- Create: `packages/cli/src/vite/plugin.ts`
- Create: `packages/cli/src/vite/config.ts`
- Test: `packages/cli/src/vite/plugin.test.ts`

**Interfaces:**
- Produces: `.crumb.md` import -> `StoryDefinition`; frontmatter and handler hot reload; inspector state preservation hook.
- Consumes: M3 compiler.

- [ ] **Step 1:** Write failing tests for compiling a fixture and invalidating on Markdown or frontmatter changes.
- [ ] **Step 2:** Implement the Vite plugin and dev server wiring.
- [ ] **Step 3:** Verify `crumb dev` reloads story changes without full page reload when compatible.
- [ ] **Step 4:** Commit.

**Acceptance:** Editing Markdown updates the running player; syntax errors appear in the inspector without crashing the server.

#### Task 3.7: Markdown release example and equivalence test

**Files:**
- Create: `examples/lighthouse-md/story/main.crumb.md`, `story/extensions.ts`, `assets/`
- Create: `examples/lighthouse-md/story.test.ts`
- Test: `packages/compiler/src/equivalence.test.ts`

**Interfaces:**
- Consumes: M3.
- Produces: the Markdown release example; proof that `lighthouse-md` and `lighthouse-js` produce equivalent command graphs.

- [ ] **Step 1:** Port `lighthouse-js` to Markdown with YAML frontmatter, keeping the same config values.
- [ ] **Step 2:** Run the same transcript tests against both versions.
- [ ] **Step 3:** Verify save/load/rewind behavior is identical.
- [ ] **Step 4:** Commit.

**Acceptance:** Markdown is first-class, not a demo; both examples pass the same story tests.

### M4 — Agent DX (weeks 7–8)

#### Task 4.1: `crumb check` and structural lint CLI

**Files:**
- Modify: `packages/cli/src/commands/check.ts`
- Test: `packages/cli/src/commands/check.test.ts`

**Interfaces:**
- Produces: `crumb check [--json] [--strict]`; exit codes; stable JSON.
- Consumes: M3 diagnostics.

- [ ] **Step 1:** Write failing CLI tests for success, errors, warnings, `--json`, and `--strict`.
- [ ] **Step 2:** Implement output formatting and exit codes.
- [ ] **Step 3:** Verify an agent can fix a misspelled target from JSON alone.
- [ ] **Step 4:** Commit.

**Acceptance:** `crumb check --json` is the primary agent validation loop.

#### Task 4.2: `crumb test` transcript runner

**Files:**
- Modify: `packages/cli/src/commands/test.ts`
- Test: `packages/cli/src/commands/test.test.ts`

**Interfaces:**
- Produces: `crumb test [--reporter json]`; runs Vitest story tests and `.crumbtest.md` transcripts.
- Consumes: `@crumb/testing`.

- [ ] **Step 1:** Write failing tests for passing/failing transcripts and JSON output.
- [ ] **Step 2:** Implement discovery and runner.
- [ ] **Step 3:** Verify failure output names the step and expected/actual text.
- [ ] **Step 4:** Commit.

**Acceptance:** An agent can write a transcript, run one command, and self-correct.

#### Task 4.3: `crumb graph` and `story.index.json`

**Files:**
- Modify: `packages/cli/src/commands/graph.ts`
- Modify: `packages/cli/src/commands/build.ts`
- Test: `packages/cli/src/commands/graph.test.ts`

**Interfaces:**
- Produces: graph JSON, index emission, documented schema version.
- Consumes: M3 index builder.

- [ ] **Step 1:** Write failing snapshot tests for graph/index output.
- [ ] **Step 2:** Implement CLI wiring and docs.
- [ ] **Step 3:** Verify index is emitted for both JS and Markdown stories.
- [ ] **Step 4:** Commit.

**Acceptance:** Tools/agents can navigate the story without loading the runtime.

#### Task 4.4: Templates, `crumb new`, and `AGENTS.md`

**Files:**
- Create: `templates/starter-if/*`, `templates/starter-vn/*`
- Create: `packages/cli/src/commands/new.ts`
- Create: `packages/cli/src/templates/agent-md.ts`
- Test: `packages/cli/src/commands/new.test.ts`

**Interfaces:**
- Produces: `crumb new <name> --template if|vn`; generated entry file with config (YAML frontmatter or `defineStory`), test, assets note, and `AGENTS.md`.
- Consumes: M3/M4.

- [ ] **Step 1:** Write failing tests for generated file set and valid `crumb check`.
- [ ] **Step 2:** Implement templates and substitution.
- [ ] **Step 3:** Verify a fresh project runs `crumb dev` and `crumb test` with no edits.
- [ ] **Step 4:** Commit.

**Acceptance:** A human or agent can go from empty directory to running story in one command.

#### Task 4.5: Docs and `llms.txt`

**Files:**
- Create: `docs/guides/first-story.md`, `docs/format/reference.md`, `docs/guides/packaging.md`
- Create: `docs/llms.txt`, `docs/llms-full.txt`
- Modify: `examples/*/AGENTS.md`

**Interfaces:**
- Produces: docs that match the fixtures; no undocumented syntax.
- Consumes: all format decisions.

- [ ] **Step 1:** Write the format reference with a complete directive/expression table.
- [ ] **Step 2:** Write the first-story and packaging guides with exact commands.
- [ ] **Step 3:** Generate agent docs from the same reference; check every example against `crumb check`.
- [ ] **Step 4:** Commit.

**Acceptance:** Docs examples compile; an agent can follow `llms.txt` without asking for repo context.

### M5 — Packaging (weeks 8–10)

#### Task 5.1: Static web build

**Files:**
- Modify: `packages/cli/src/commands/build.ts`
- Create: `packages/cli/src/build/web.ts`
- Test: `packages/cli/src/build/web.test.ts`

- [ ] **Step 1:** Write failing tests for relative base paths, asset copying, index emission, and error-exit behavior.
- [ ] **Step 2:** Implement the Vite production build wrapper.
- [ ] **Step 3:** Verify the output runs from a static server and a subpath.
- [ ] **Step 4:** Commit.

**Acceptance:** `crumb build` produces a portable static site.

#### Task 5.2: Tauri desktop packaging

**Files:**
- Create: `templates/tauri/*`
- Create: `packages/cli/src/tauri/scaffold.ts`
- Create: `packages/cli/src/commands/package.ts`
- Test: `packages/cli/src/tauri/scaffold.test.ts`

- [ ] **Step 1:** Write failing tests for template copy, story config app ID/name/version substitution, icon path, and missing `dist` handling.
- [ ] **Step 2:** Implement scaffolding and `crumb package --target desktop`.
- [ ] **Step 3:** Build a Windows installer in CI; verify app loads offline.
- [ ] **Step 4:** Commit.

**Acceptance:** One command turns a story into a Windows app.

#### Task 5.3: Android packaging

**Files:**
- Create: `packages/cli/src/tauri/android.ts`
- Create: `.github/workflows/android.yml`
- Test: `packages/cli/src/tauri/android.test.ts`

- [ ] **Step 1:** Write failing tests for Android target setup and missing-toolchain diagnostics.
- [ ] **Step 2:** Implement `crumb package --target android` and `crumb doctor` checks.
- [ ] **Step 3:** Build a debug APK in CI; install on a device/emulator.
- [ ] **Step 4:** Commit.

**Acceptance:** One command/CI job turns a story into an installable Android APK.

#### Task 5.4: Platform save/progress stores

**Files:**
- Create: `packages/player/src/storage/web.ts`
- Create: `packages/player/src/storage/tauri.ts`
- Test: `packages/player/src/storage/web.test.ts`

- [ ] **Step 1:** Write failing tests for save slots, autosave, progress persistence, export/import, and corrupt data.
- [ ] **Step 2:** Implement IndexedDB and Tauri filesystem stores behind `SaveStore`/`ProgressStore`.
- [ ] **Step 3:** Verify path scoping and permissions.
- [ ] **Step 4:** Commit.

**Acceptance:** Saves work offline on web, Windows, and Android with the same UI.

#### Task 5.5: Mobile lifecycle and polish

**Files:**
- Modify: `packages/player/src/styles.css`
- Create: `packages/player/src/platform/android.ts`
- Test: `packages/player/e2e/android-lifecycle.spec.ts`

- [ ] **Step 1:** Write failing tests for back-button behavior, safe-area layout, background autosave, and audio pause/resume.
- [ ] **Step 2:** Implement platform hooks.
- [ ] **Step 3:** Verify on a real device/emulator with the APK.
- [ ] **Step 4:** Commit.

**Acceptance:** Android app feels native enough: no clipped controls, no lost progress, no stuck audio.

#### Task 5.6: CI release pipeline

**Files:**
- Modify: `.github/workflows/ci.yml`, `e2e.yml`, `desktop.yml`, `android.yml`
- Create: `.github/workflows/release.yml`
- Create: `docs/guides/signing.md`

- [ ] **Step 1:** Write workflow tests via `act` or dry runs where possible; otherwise validate YAML and commands.
- [ ] **Step 2:** Implement tag-driven artifacts for web/Windows/Android.
- [ ] **Step 3:** Document signing secrets and store submission as follow-ups.
- [ ] **Step 4:** Commit.

**Acceptance:** A tagged release produces downloadable artifacts; unsigned builds are clearly labeled.

### M6 — Hardening and release (week 10–11)

#### Task 6.1: Accessibility and performance pass

- [ ] Run axe on web/desktop; fix violations.
- [ ] Test keyboard-only play, reduced motion, text scaling, screen-reader labels.
- [ ] Measure large-story load/index time; lazy-load images/audio.
- [ ] Commit.

**Acceptance:** No critical/serious axe violations; a 30-minute story loads under a reasonable target on mid-range mobile.

#### Task 6.2: Save compatibility and recovery

- [ ] Add save migration hook and version policy.
- [ ] Test corrupt/old saves, missing scenes, and export-save recovery.
- [ ] Verify timeline cap behavior and save size on a long story.
- [ ] Commit.

**Acceptance:** A player never loses a save without an export path; version mismatches are explained.

#### Task 6.3: Docs, examples, and release

- [ ] Finalize format reference, packaging guides, troubleshooting.
- [ ] Ship both JS and Markdown examples with built web artifacts.
- [ ] Publish packages (`@crumb/*`) and a demo site.
- [ ] Write release notes and known limitations.
- [ ] Commit/tag `v0.1.0`.

**Acceptance:** A new author can follow the docs and ship a story without reading the engine source.

#### Task 6.4: Manual device matrix

- [ ] Windows 10/11 desktop.
- [ ] Android device/emulator, portrait and landscape.
- [ ] Chrome, Firefox, Safari desktop; Android WebView.
- [ ] Save/load/rewind, audio unlock, back button, background/resume.
- [ ] Record results in `docs/qa/matrix.md`.

**Acceptance:** Known issues documented; no release-blocking platform bug.

---

## 7. v0.1 Acceptance Criteria

A release candidate is ready when all of these are true:

- `crumb new` creates a valid IF and VN project; both run with `crumb dev`.
- A story can be authored in JS/TS, Markdown, or Markdown + extensions; both formats compile to the same behavior.
- `crumb check` catches unknown scenes, duplicate IDs, undefined vars, type errors, dead ends, unreachable scenes, missing assets, and malformed or invalid frontmatter with file/line.
- `crumb test` runs transcript tests headlessly and reports precise failures.
- The player supports VN and reader themes, BGM/SFX, text speeds, auto/skip, backlog, save slots, autosave, export/import, settings, and choice-level rewind across saves.
- Rewind can be disabled per story; seen-text progress persists; manual saves are never mutated by rewind.
- The inspector exposes state, graph, timeline, assets, jump, rewind, and hot reload; production builds exclude it.
- `crumb build` produces a static web game; `crumb package` produces a Windows installer and Android APK.
- CI builds web, Windows, and Android artifacts from a tag.
- Both example stories pass e2e on desktop and mobile viewports.
- Docs, `AGENTS.md`, and `llms.txt` match the implementation; every example passes `crumb check`.

## 8. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Scope creep into a visual editor/platform | Locked non-goals; inspector only; per-story builds. Revisit after v0.1. |
| Markdown DSL ambiguity | Fixtures first, one canonical example, compiler diagnostics with suggestions, docs examples checked in CI. |
| YAML frontmatter errors or unsafe YAML | Strict YAML 1.2 subset, duplicate-key and unknown-key errors, no anchors/aliases/custom tags, line/column diagnostics, golden configs. |
| Rewind save bloat/timeline bugs | Snapshot only at choices, cap timeline/backlog, save/load/rewind matrix tests, size benchmark. |
| Tauri Android toolchain pain | Week-one spike, `crumb doctor`, CI-built APK, documented env vars. |
| WebView audio/lifecycle differences | First-gesture unlock, pause/resume hooks, manual device matrix, HTMLAudio-based manager. |
| JS nondeterminism breaks tests/rewind | Seeded RNG API, docs warnings, dev warning for direct `Math.random`, deterministic transcript tests. |
| Agent-generated stories are structurally weak | Structural lint, templates, transcript tests, `AGENTS.md`; no attempt to judge prose quality. |
| Large stories slow the inspector/graph | Index generation benchmark, lazy asset loading, pagination in inspector. |
| Save compatibility across story edits | Versioned saves, story-version warning, export-save recovery, migration hook. |

## 9. Timeline

Focused solo/AI-assisted estimate:

| Phase | Target |
|---|---|
| M0 foundation + Tauri spike | Week 1 |
| M1 core runtime | Weeks 2–3 |
| M2 player + inspector + JS vertical slice | Weeks 3–5 |
| M3 Markdown compiler + Markdown example | Weeks 5–7 |
| M4 agent DX + docs/templates | Weeks 7–8 |
| M5 packaging + CI | Weeks 8–10 |
| M6 hardening + release | Weeks 10–11 |

The vertical slice is the go/no-go point: a real story must be playable on web, desktop, and Android with save/rewind and the inspector before Markdown work starts. If the schedule slips, cut Markdown or custom components before cutting the inspector or rewind.

## 10. Execution Handoff

Plan file: `docs/superpowers/plans/2026-12-13-crumb-engine-v0.1.md`

Recommended execution: **native** — one implementer works through M0–M2 in order so the evolving session/types stay coherent, then a fresh reviewer checks the vertical slice. Use **subagent-driven** if you want an independent reviewer after every task; the task interfaces are written to support that.

Before execution:

1. Confirm the config model: `defineStory` for JS, YAML frontmatter for Markdown, no standalone config file.
2. Confirm the v0.1 scope and timeline.
3. Choose native or subagent-driven execution.
4. Exit plan mode; implementation starts with Task 0.1.
