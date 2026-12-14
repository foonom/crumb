# Player saves, backlog, and rewind

`createPlayer()` accepts a `SaveStore` and autosaves to `autosave` whenever a
choice is presented. Manual slots use `slot-1` through `slot-12`. Loading a
slot validates it with `loadSession()` and replaces the live session without
reloading the page; progress (seen text) and manual slots are never rewound.

## Save menu

`createSaveMenu({ store, serialize, onLoad })` renders twelve manual slots plus
the autosave slot. It exposes `save`, `load`, `remove`, `exportSlot`, and
`importSlot` for hosts that want their own controls. The autosave slot cannot be
saved or deleted manually; it follows the current play position and choices.

Export produces the same JSON accepted by `importSlot()` and `crumb` save tools.
Imports are structurally validated before being written, so corrupt JSON never
replaces a good slot.

## Backlog and rewind

`createBacklog()` renders narration, dialogue, choice, and ending entries.
Choice entries with a retained timeline id get a Rewind button when the story
config is `rewind: "choices"`. The player opens a confirmation dialog
(`createRewindDialog()`) before truncating later choices.

Autosave follows a rewind. Manual saves made before the rewind remain
untouched. With `rewind: "off"` the backlog omits rewind buttons and timeline
entries are not recorded by the core session.
