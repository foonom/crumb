# Golden fixtures

These fixtures freeze the v0.1 story format before the compiler and runtime are
built. Compiler tests in M3 consume them; runtime tests in M1 use the same
`StoryDefinition` shape.

## Files

| File | Purpose |
|---|---|
| `lighthouse/main.crumb.md` | Canonical Markdown story. Exercises frontmatter, prose, dialogue, choices, conditions, effects, every directive, and every expression operator. |
| `lighthouse/story.ts` | Equivalent JS/TS story using the public command helpers. |
| `lighthouse/extensions.ts` | Shared handlers/components referenced by both stories. |
| `expected/commands.json` | Semantic command lists for every scene, with `source` fields omitted. Both authoring surfaces must produce these commands. |
| `expected/story.index.json` | The read-only `story.index.json` emitted for the Markdown story, including source lines. |

## Rules

- Source lines in `story.index.json` refer to `main.crumb.md` and must stay
  stable. Adding or removing a line above a command means updating the index.
- `commands.json` stores conditions as expression ASTs. `story.index.json`
  stores them as source strings because the index is for humans and agents.
- JS conditions are functions and cannot be compared structurally. The M3
  equivalence test compares command structure with conditions normalized to
  their source labels.
- Optional command fields are omitted, never `null`, so JSON snapshots stay
  stable under `exactOptionalPropertyTypes`.
- `fixtures/lighthouse/main.crumb.md` must stay lint-clean: reachable scenes,
  no dead ends, known targets, known handlers/components, and known variables.

## Expression coverage

`main.crumb.md` deliberately packs the expression grammar into its conditions:

- literals: string, number, boolean, `null`
- variables: `trust`, `hasKey`, `inventory`, `note`
- operators: `+ - * / % == != < <= > >= && || !`
- functions: `length`, `contains`, `visited`, `seen`, `chance`
