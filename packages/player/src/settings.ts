import type { TextSpeed } from '@crumb/core';

export interface AudioSettings {
  /** Global multiplier applied to both music and SFX. */
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface PlayerSettings extends AudioSettings {
  textSpeed: TextSpeed;
  autoAdvance: boolean;
  autoDelayMs: number;
  skipRead: boolean;
  /** Multiplier for player text size (0.85–1.5). */
  textScale: number;
}

export type SettingsPatch = Partial<PlayerSettings>;

export const DEFAULT_SETTINGS: PlayerSettings = Object.freeze({
  masterVolume: 1,
  musicVolume: 0.7,
  sfxVolume: 0.9,
  muted: false,
  textSpeed: 'normal',
  autoAdvance: false,
  autoDelayMs: 1500,
  skipRead: false,
  textScale: 1,
});

/** Alias kept for callers that prefer an explicit player prefix. */
export const DEFAULT_PLAYER_SETTINGS = DEFAULT_SETTINGS;

const TEXT_SPEEDS: readonly TextSpeed[] = ['slow', 'normal', 'fast', 'instant'];
const MIN_AUTO_DELAY_MS = 250;
const MAX_AUTO_DELAY_MS = 15_000;
const MIN_TEXT_SCALE = 0.85;
const MAX_TEXT_SCALE = 1.5;

export interface SettingsStore {
  load(): SettingsPatch | null;
  save(settings: PlayerSettings): void;
  clear(): void;
}

export interface MemorySettingsStore extends SettingsStore {
  snapshot(): SettingsPatch | null;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function volume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return clamp(value, 0, 1);
}

/** Merge a partial settings patch over defaults (or an existing base). */
export function normalizeSettings(
  patch?: SettingsPatch | null,
  base: PlayerSettings = DEFAULT_SETTINGS,
): PlayerSettings {
  const source = patch ?? {};
  const textSpeed =
    typeof source.textSpeed === 'string' && TEXT_SPEEDS.includes(source.textSpeed)
      ? source.textSpeed
      : base.textSpeed;
  const autoDelay =
    typeof source.autoDelayMs === 'number' && Number.isFinite(source.autoDelayMs)
      ? Math.round(clamp(source.autoDelayMs, MIN_AUTO_DELAY_MS, MAX_AUTO_DELAY_MS))
      : base.autoDelayMs;
  const textScale =
    typeof source.textScale === 'number' && Number.isFinite(source.textScale)
      ? clamp(source.textScale, MIN_TEXT_SCALE, MAX_TEXT_SCALE)
      : base.textScale;

  return {
    masterVolume: volume(source.masterVolume, base.masterVolume),
    musicVolume: volume(source.musicVolume, base.musicVolume),
    sfxVolume: volume(source.sfxVolume, base.sfxVolume),
    muted: typeof source.muted === 'boolean' ? source.muted : base.muted,
    textSpeed,
    autoAdvance: typeof source.autoAdvance === 'boolean' ? source.autoAdvance : base.autoAdvance,
    autoDelayMs: autoDelay,
    skipRead: typeof source.skipRead === 'boolean' ? source.skipRead : base.skipRead,
    textScale,
  };
}

export function createMemorySettingsStore(initial?: SettingsPatch | null): MemorySettingsStore {
  let stored: SettingsPatch | null =
    initial === undefined || initial === null ? null : { ...initial };

  return {
    load(): SettingsPatch | null {
      return stored === null ? null : { ...stored };
    },
    save(settings: PlayerSettings): void {
      stored = { ...settings };
    },
    clear(): void {
      stored = null;
    },
    snapshot(): SettingsPatch | null {
      return stored === null ? null : { ...stored };
    },
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const SETTINGS_STORAGE_KEY = 'crumb.settings.v1';

/** Persist settings as JSON in localStorage (or any compatible storage). */
export function createWebSettingsStore(
  storage: StorageLike | undefined = typeof localStorage === 'undefined' ? undefined : localStorage,
  key = SETTINGS_STORAGE_KEY,
): SettingsStore {
  return {
    load(): SettingsPatch | null {
      if (!storage) {
        return null;
      }
      try {
        const raw = storage.getItem(key);
        if (raw === null) {
          return null;
        }
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          return null;
        }
        return parsed as SettingsPatch;
      } catch {
        return null;
      }
    },
    save(settings: PlayerSettings): void {
      if (!storage) {
        return;
      }
      try {
        storage.setItem(key, JSON.stringify(settings));
      } catch {
        // Storage can be disabled or full; settings still work in memory.
      }
    },
    clear(): void {
      if (!storage) {
        return;
      }
      try {
        storage.removeItem(key);
      } catch {
        // Ignore storage failures.
      }
    },
  };
}

export interface SettingsManagerOptions {
  store?: SettingsStore;
  /** Story/config defaults, overridden by persisted values. */
  initial?: SettingsPatch;
  onChange?: (settings: PlayerSettings) => void;
}

export interface SettingsManager {
  readonly settings: PlayerSettings;
  update(patch: SettingsPatch): PlayerSettings;
  reset(): PlayerSettings;
  subscribe(listener: (settings: PlayerSettings) => void): () => void;
}

export function createSettingsManager(options: SettingsManagerOptions = {}): SettingsManager {
  const store = options.store ?? createMemorySettingsStore();
  const listeners = new Set<(settings: PlayerSettings) => void>();
  const persisted = store.load();
  let settings = normalizeSettings(
    { ...(options.initial ?? {}), ...(persisted ?? {}) },
    DEFAULT_SETTINGS,
  );

  function emit(): void {
    for (const listener of [...listeners]) {
      listener(settings);
    }
    options.onChange?.(settings);
  }

  function update(patch: SettingsPatch): PlayerSettings {
    settings = normalizeSettings({ ...settings, ...patch }, settings);
    store.save(settings);
    emit();
    return settings;
  }

  function reset(): PlayerSettings {
    settings = normalizeSettings();
    store.clear();
    emit();
    return settings;
  }

  function subscribe(listener: (settings: PlayerSettings) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    get settings() {
      return settings;
    },
    update,
    reset,
    subscribe,
  };
}
