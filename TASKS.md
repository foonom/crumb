# Crumb — Task Tracker

Progress tracker for the v0.1 implementation plan in
[`docs/superpowers/plans/2026-12-13-crumb-engine-v0.1.md`](docs/superpowers/plans/2026-12-13-crumb-engine-v0.1.md).
Update this file at the end of every task, before committing.

## Current position

- **Milestone:** M3 — Markdown compiler
- **Task:** 3.6 — Vite plugin and hot reload (complete)
- **Next:** 3.7 Markdown release example and equivalence test

## Status legend

- [x] done
- [ ] not started
- [~] in progress
- [!] blocked

## M0 — Foundation and spikes

- [x] **0.1 Monorepo bootstrap** — pnpm workspace, strict TS, Biome, Vitest, CI recipe
- [x] **0.2 Tauri 2 desktop and Android spike** — spike app, CI recipes, platform guide
- [x] **0.3 Format fixtures and expected output** — Markdown/JS lighthouse fixtures + golden commands/index
- [x] **0.4 Core public types** — `packages/core/src/types.ts` + type tests

## M1 — Core runtime

- [x] **1.1 Story builder and static validation** — `defineStory`, `validateStory`, graph diagnostics
- [x] **1.2 Session and presentation loop** — traversal, presentations, stage updates
- [x] **1.3 Variables, conditions, and effects** — state, expression evaluation, runtime diagnostics
- [x] **1.4 Choices, goto, endings** — filtering, effects, invalid-index errors
- [x] **1.5 History, visited, and read progress** — backlog, progress store, caps
- [x] **1.6 Seeded RNG** — deterministic `random`/`chance`, save/restore
- [x] **1.7 Save and load** — schema, validation, round-trip, load-at-choice
- [x] **1.8 Choice timeline and rewind** — snapshots, truncation, cap, `rewind: "off"`
- [x] **1.9 Headless renderer and transcript tests** — `runTranscript`, `testStory`

## M2 — Player and inspector

- [x] **2.1 Player shell and renderer boundary** — DOM renderer, session subscription, cleanup
- [x] **2.2 Text, dialogue, and choices** — reveal, speaker label, keyboard choices
- [x] **2.3 VN stage** — declarative background and sprite layers, reader degradation
- [x] **2.4 Audio, settings, auto/skip**
- [x] **2.5 Save/load, backlog, and rewind UI**
- [x] **2.6 Responsive layout and accessibility**
- [x] **2.7 Inspector**
- [x] **2.8 JS vertical slice and end-to-end test**

## M3 — Markdown compiler

- [x] **3.1 YAML frontmatter and story config**
- [x] **3.2 Markdown scene and prose extraction**
- [x] **3.3 Choices, conditions, and directives**
- [x] **3.4 Expression parser, evaluator, and type checks**
- [x] **3.5 Source maps, diagnostics, and structural lint**
- [x] **3.6 Vite plugin and hot reload**
- [ ] **3.7 Markdown release example and equivalence test**

## M4 — Agent DX

- [ ] **4.1 `crumb check` and structural lint CLI**
- [ ] **4.2 `crumb test` transcript runner**
- [ ] **4.3 `crumb graph` and `story.index.json`**
- [ ] **4.4 Templates, `crumb new`, and `AGENTS.md`**
- [ ] **4.5 Docs and `llms.txt`**

## M5 — Packaging

- [ ] **5.1 Static web build**
- [ ] **5.2 Tauri desktop packaging**
- [ ] **5.3 Android packaging**
- [ ] **5.4 Platform save/progress stores**
- [ ] **5.5 Mobile lifecycle and polish**
- [ ] **5.6 CI release pipeline**

## M6 — Hardening and release

- [ ] **6.1 Accessibility and performance pass**
- [ ] **6.2 Save compatibility and recovery**
- [ ] **6.3 Docs, examples, and release**

## Work log

| Date | Task | Notes |
|---|---|---|
| 2026-12-13 | 0.1 | Workspace, lint, typecheck, test, build all green. |
| 2026-12-13 | 0.2 | Spike app + Tauri shell committed; platform checklist documented. |
| 2026-12-13 | 0.3 | Markdown + JS lighthouse fixtures, extensions, golden commands and story index committed. |
| 2026-12-13 | 0.4 | Public types for commands, presentations, saves, sessions, diagnostics, and index; `if` branches use `consequent`/`alternate` to avoid thenable objects. |
| 2026-12-13 | 1.1 | `defineStory` + command helpers, expression evaluator, seeded RNG, state cloning, and graph/type diagnostics with suggestions. |
| 2026-12-13 | 1.2–1.6 | Session loop with flat `if` lowering, stage state, handlers, choice filtering/effects via hidden scenes, backlog/visited/progress caps, and deterministic RNG. |
| 2026-12-13 | 1.7 | Versioned save schema, structural validation with `CRB102`, JSON round-trip, load-at-choice, and memory save store. |
| 2026-12-13 | 1.8 | Choice snapshots, truncating rewind, timeline cap, `rewind: "off"`, and rewind/load matrix coverage. |
| 2026-12-13 | 1.9 | Headless renderer with auto-advanced text, transcript parser (`expect`/`choose`/`set`/`save`/`load`/`rewind`), precise failure reports, and `testStory`; testing now references core via workspace project references. |
| 2026-12-13 | 2.1 | DOM player shell with renderer boundary, narration/dialogue/choice rendering, stage/backlog/modal surfaces, happy-dom tests, and cleanup on unmount. |
| 2026-12-13 | 2.2 | Timer-based text reveal with click-to-complete, speaker/ending labels, accessible choice group with roving focus, arrow/Home/End navigation, Enter/Space selection, and disabled-option skipping. |
| 2026-12-13 | 2.3 | VN stage with declarative background/sprite layers, left/center/right slots, expression updates, reader-mode sprite suppression, motion-preference detection, and reduced-motion CSS. |
| 2026-12-13 | 2.4 | BGM/SFX manager with fades, per-channel volumes, first-gesture unlock, persisted settings, auto-advance, and skip-read driven by session seen flags; sfx events ride session snapshots, and `seen` is exposed on presentations. |
| 2026-12-13 | 2.5 | Save menu (12 slots + autosave, import/export), backlog view with rewind buttons, confirmation dialog, live player load, and autosave that follows rewind while manual slots stay put. |
| 2026-12-13 | 2.6 | Full-viewport safe-area layout, mobile bottom-sheet menu, focus traps and Escape handling, text scaling, 44px targets, and Playwright/axe coverage at phone and desktop sizes. |
| 2026-12-14 | 2.7 | Dev-only inspector overlay with state edit/import/reset, scene graph with broken and unreachable links, timeline rewind, asset references, backlog, error console, `F2`/`Ctrl+Shift+I`, `window.__CRUMB__`, and a production-bundle exclusion test. |
| 2026-12-14 | 2.8 | Playable `examples/lighthouse-js` slice with two branches, trust/key/lantern variables, conditional choices, resolved SVG/WAV assets, localStorage saves, and a lantern custom component. Added DOM component mounting, asset resolution hooks, transcript coverage, multi-web-server Playwright play/rewind/save/reload/load flow, audio-unlock and axe checks at phone and desktop sizes. |
| 2026-12-14 | 3.1 | YAML 1.2 frontmatter extraction with BOM/CRLF handling, body line offsets, path locations, and a strict subset (no anchors, aliases, merge keys, block scalars, custom tags, duplicate keys, or multiple documents); schema validation with defaults, suggestions, JSON-compatible variables, project-relative extensions, `CRB010`/`CRB009` positions, and golden fixture coverage. |
| 2026-12-14 | 3.2 | Line-oriented Markdown subset parser with heading/paragraph/list/directive/rule blocks, comment and CRLF handling, exact body line offsets, slug and `{#id}` scene IDs, prose narration/dialogue compilation, display-name speaker resolution with `CRB013` warnings, duplicate-scene `CRB002` errors, and golden fixture location coverage. |
| 2026-12-14 | 3.3 | Choice groups with conditions and per-choice effects, nested `::if`/`::else`/`::endif` lowering, every v0.1 directive mapped to JS helper command shapes, JSON-literal versus expression `::set` values, structural `CRB008` diagnostics, a Pratt expression parser for conditions, and golden `commands.json` equivalence. |
| 2026-12-14 | 3.4 | Pratt parser for the shared `ExpressionNode` AST with a documented operator table, string/number/boolean literals, built-in function calls, property-access and arbitrary-call rejection, token-precise `CRB004` syntax diagnostics, expression span tracking, `CRB003`/`CRB004` static type checks against frontmatter `vars`, compiler-side evaluation that delegates to the core runtime, deterministic `chance()` via the seeded RNG, and Markdown condition/`::set` type-check integration. |
| 2026-12-14 | 3.5 | Stable diagnostic construction, dedupe/sort, and versioned JSON reports; structural lint over core validation plus missing assets (`CRB007`), direct `Math.random`/`Date.now` source scanning (`CRB012`), unused variables (`CRB015`), and missing endings (`CRB016`); and a `story.index.json` builder that strips effects, renders conditions as source text, and matches the golden lighthouse index. |
| 2026-12-14 | 3.6 | Vite plugin compiling `.crumb.md` imports into plain `StoryDefinition` modules, frontmatter `extensions` imports merged into handlers/components, compile errors carrying `CRB` diagnostics, Markdown and extension dependency hot invalidation, a state-preservation `crumb:story-update` HMR event, and a `crumbViteConfig` helper. |

## Working agreements

- Follow the plan's test-first steps: write failing tests, implement, verify, commit.
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` before each commit.
- Keep fixtures and docs in sync with the format spec; when the plan and spec
  disagree, prefer the spec and note the divergence here.
- Commit each task separately with a `feat:`/`chore:`/`docs:` message.
