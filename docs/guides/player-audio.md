# Player audio and playback

The player owns background music and sound effects through
`createAudioManager()` in `@crumb/player`. Story music is driven by
`StageState.music`; SFX arrive as one-shot events on each session snapshot, so
saves and rewinds never replay old sounds.

## First-gesture unlock

Browsers and WebViews block autoplay until a user gesture. The player calls
`audio.unlock()` from the first `pointerdown` or `keydown` on its root
element. Music requested before that point is loaded and waits for the gesture;
SFX attempts to play and is silently dropped if the platform rejects it.

Android/iOS WebViews behave the same way. Keep the player's root element in
the gesture path (do not cover it with a non-interactive overlay) so the unlock
listener can run.

## Asset ids

Story music is authored with short ids. Pass `resolveAsset` to `createPlayer()`
(or `audioOptions.resolveAsset` for audio only) to map ids to URLs; the same
hook also resolves background ids. See
[player-components.md](player-components.md#asset-resolution) and the
`examples/lighthouse-js` asset map for a working setup.

## Settings

`createSettingsManager()` stores volumes, mute, text speed, auto-advance, and
skip-read. `createWebSettingsStore()` persists them to `localStorage` under
`crumb.settings.v1`; storage failures fall back to in-memory settings. Story
config supplies defaults, and persisted values win over them.

## Auto and skip

`createAutoAdvance()` waits for the text reveal to finish, then advances after
`autoDelayMs`. Auto mode stops at choices and endings. Skip-read uses the
`seen` flag on narration/dialogue presentations and stops as soon as it reaches
unread text, turning `skipRead` back off.

## Android lifecycle

Call `audio.pause()` when the app backgrounds and `audio.resume()` when it
returns. The music track, position, and volume are retained. Autosave on
background is handled by the save layer (task 2.5), not the audio manager.
