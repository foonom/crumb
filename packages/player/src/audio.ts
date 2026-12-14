import {
  type AudioSettings,
  DEFAULT_SETTINGS,
  normalizeSettings,
  type PlayerSettings,
} from './settings';

/**
 * Minimal wrapper around an audio element. Tests inject a fake; browsers use
 * `HTMLAudioElement`. The interface deliberately omits events we do not need.
 */
export interface AudioTrack {
  src: string;
  loop: boolean;
  volume: number;
  currentTime: number;
  play(): Promise<void> | void;
  pause(): void;
  onended?: ((event: Event) => void) | null;
}

export type AudioTrackFactory = (src: string) => AudioTrack;

export interface MusicOptions {
  loop?: boolean;
  fadeMs?: number;
}

export interface AudioManagerOptions {
  settings?: AudioSettings;
  createTrack?: AudioTrackFactory;
  /** Map a story asset id to a URL/path. Defaults to the asset id itself. */
  resolveAsset?: (asset: string) => string;
  /** How often fades update, in milliseconds. */
  fadeStepMs?: number;
}

export interface AudioManager {
  readonly unlocked: boolean;
  readonly musicAsset: string | null;
  readonly settings: AudioSettings;
  unlock(): void;
  updateSettings(patch: Partial<AudioSettings>): AudioSettings;
  playMusic(asset: string, options?: MusicOptions): void;
  stopMusic(fadeMs?: number): void;
  playSfx(asset: string): void;
  applyStage(music: { asset: string; loop: boolean } | null): void;
  pause(): void;
  resume(): void;
  destroy(): void;
}

const DEFAULT_FADE_STEP_MS = 20;

function defaultTrack(src: string): AudioTrack {
  const audio = new Audio();
  audio.src = src;
  return audio;
}

function effectiveVolume(settings: AudioSettings, channel: 'music' | 'sfx'): number {
  if (settings.muted) {
    return 0;
  }
  const channelVolume = channel === 'music' ? settings.musicVolume : settings.sfxVolume;
  return Math.min(Math.max(settings.masterVolume * channelVolume, 0), 1);
}

export function createAudioManager(options: AudioManagerOptions = {}): AudioManager {
  const createTrack = options.createTrack ?? defaultTrack;
  const resolveAsset = options.resolveAsset ?? ((asset: string) => asset);
  const fadeStepMs = Math.max(1, options.fadeStepMs ?? DEFAULT_FADE_STEP_MS);

  let settings: PlayerSettings = normalizeSettings({
    ...DEFAULT_SETTINGS,
    ...(options.settings ?? {}),
  });
  let unlocked = false;
  let musicTrack: AudioTrack | null = null;
  let musicAsset: string | null = null;
  let musicPaused = false;
  let pendingStart = false;
  let volumeBeforePause: number | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  const sfxTracks = new Set<AudioTrack>();
  let destroyed = false;

  function cancelFade(): void {
    if (fadeTimer !== undefined) {
      clearTimeout(fadeTimer);
      fadeTimer = undefined;
    }
  }

  function start(track: AudioTrack): void {
    try {
      const result = track.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Autoplay or a missing file can reject; the next gesture retries.
        });
      }
    } catch {
      // Ignore playback failures; the story should keep running.
    }
  }

  function fadeTo(
    track: AudioTrack,
    target: number,
    durationMs: number,
    onDone?: () => void,
  ): void {
    cancelFade();
    if (durationMs <= 0) {
      track.volume = target;
      onDone?.();
      return;
    }
    const startVolume = track.volume;
    const steps = Math.max(1, Math.ceil(durationMs / fadeStepMs));
    const stepDuration = durationMs / steps;
    let step = 0;

    function tick(): void {
      fadeTimer = undefined;
      if (destroyed) {
        return;
      }
      step += 1;
      const progress = step / steps;
      track.volume = startVolume + (target - startVolume) * progress;
      if (step >= steps) {
        track.volume = target;
        onDone?.();
        return;
      }
      fadeTimer = setTimeout(tick, stepDuration);
    }

    fadeTimer = setTimeout(tick, stepDuration);
  }

  function stopTrack(track: AudioTrack | null): void {
    if (!track) {
      return;
    }
    try {
      track.pause();
    } catch {
      // Ignore teardown failures.
    }
  }

  function playSfx(asset: string): void {
    if (destroyed) {
      return;
    }
    const track = createTrack(resolveAsset(asset));
    track.loop = false;
    track.volume = effectiveVolume(settings, 'sfx');
    track.onended = () => {
      sfxTracks.delete(track);
    };
    sfxTracks.add(track);
    start(track);
  }

  function playMusic(asset: string, musicOptions: MusicOptions = {}): void {
    if (destroyed) {
      return;
    }
    const loop = musicOptions.loop ?? true;
    if (musicAsset === asset && musicTrack) {
      musicTrack.loop = loop;
      if (unlocked && musicPaused) {
        musicPaused = false;
        start(musicTrack);
      }
      return;
    }

    cancelFade();
    stopTrack(musicTrack);
    musicTrack = null;
    pendingStart = false;
    musicPaused = false;

    const track = createTrack(resolveAsset(asset));
    track.loop = loop;
    track.currentTime = 0;
    musicTrack = track;
    musicAsset = asset;

    const targetVolume = effectiveVolume(settings, 'music');
    if (!unlocked) {
      track.volume = targetVolume;
      pendingStart = true;
      return;
    }

    const fadeMs = musicOptions.fadeMs ?? 0;
    track.volume = fadeMs > 0 ? 0 : targetVolume;
    start(track);
    if (fadeMs > 0) {
      fadeTo(track, targetVolume, fadeMs);
    }
  }

  function stopMusic(fadeMs = 0): void {
    const track = musicTrack;
    musicAsset = null;
    pendingStart = false;
    musicPaused = false;
    volumeBeforePause = null;
    if (!track) {
      return;
    }

    if (fadeMs > 0 && unlocked) {
      fadeTo(track, 0, fadeMs, () => {
        stopTrack(track);
        if (musicTrack === track) {
          musicTrack = null;
        }
      });
      return;
    }

    cancelFade();
    stopTrack(track);
    musicTrack = null;
  }

  function unlock(): void {
    if (destroyed || unlocked) {
      return;
    }
    unlocked = true;
    if (musicTrack && pendingStart) {
      pendingStart = false;
      start(musicTrack);
    }
  }

  function updateSettings(patch: Partial<AudioSettings>): AudioSettings {
    settings = normalizeSettings({ ...settings, ...patch }, settings);
    if (musicTrack) {
      const target = effectiveVolume(settings, 'music');
      if (pendingStart) {
        musicTrack.volume = target;
      } else {
        cancelFade();
        musicTrack.volume = target;
      }
      if (volumeBeforePause !== null) {
        volumeBeforePause = target;
      }
    }
    return {
      masterVolume: settings.masterVolume,
      musicVolume: settings.musicVolume,
      sfxVolume: settings.sfxVolume,
      muted: settings.muted,
    };
  }

  function applyStage(music: { asset: string; loop: boolean } | null): void {
    if (music === null) {
      if (musicAsset !== null) {
        stopMusic();
      }
      return;
    }
    playMusic(music.asset, { loop: music.loop });
  }

  function pause(): void {
    if (!musicTrack || musicAsset === null || musicPaused) {
      return;
    }
    musicPaused = true;
    volumeBeforePause = musicTrack.volume;
    cancelFade();
    stopTrack(musicTrack);
  }

  function resume(): void {
    if (!musicTrack || musicAsset === null || !musicPaused || !unlocked) {
      return;
    }
    musicPaused = false;
    cancelFade();
    musicTrack.volume = volumeBeforePause ?? effectiveVolume(settings, 'music');
    volumeBeforePause = null;
    start(musicTrack);
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    cancelFade();
    stopTrack(musicTrack);
    for (const track of sfxTracks) {
      stopTrack(track);
    }
    sfxTracks.clear();
    musicTrack = null;
    musicAsset = null;
    pendingStart = false;
    musicPaused = false;
  }

  return {
    get unlocked() {
      return unlocked;
    },
    get musicAsset() {
      return musicAsset;
    },
    get settings() {
      return {
        masterVolume: settings.masterVolume,
        musicVolume: settings.musicVolume,
        sfxVolume: settings.sfxVolume,
        muted: settings.muted,
      };
    },
    unlock,
    updateSettings,
    playMusic,
    stopMusic,
    playSfx,
    applyStage,
    pause,
    resume,
    destroy,
  };
}
