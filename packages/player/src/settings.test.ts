import { describe, expect, it, vi } from 'vitest';

import {
  createMemorySettingsStore,
  createSettingsManager,
  createWebSettingsStore,
  DEFAULT_SETTINGS,
  normalizeSettings,
} from './settings';

describe('settings', () => {
  it('applies defaults and clamps volumes', () => {
    expect(normalizeSettings()).toEqual(DEFAULT_SETTINGS);
    expect(
      normalizeSettings({
        masterVolume: 2,
        musicVolume: -1,
        sfxVolume: Number.NaN,
        autoDelayMs: 10,
        textScale: 9,
        textSpeed: 'instant',
      }),
    ).toMatchObject({
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: DEFAULT_SETTINGS.sfxVolume,
      autoDelayMs: 250,
      textScale: 1.5,
      textSpeed: 'instant',
    });
  });

  it('ignores unknown text speeds and non-boolean flags', () => {
    const normalized = normalizeSettings({
      textSpeed: 'ludicrous' as never,
      autoAdvance: 'yes' as never,
      skipRead: 1 as never,
    });
    expect(normalized.textSpeed).toBe(DEFAULT_SETTINGS.textSpeed);
    expect(normalized.autoAdvance).toBe(false);
    expect(normalized.skipRead).toBe(false);
  });

  it('persists updates through a memory store and notifies subscribers', () => {
    const store = createMemorySettingsStore();
    const onChange = vi.fn();
    const manager = createSettingsManager({ store, onChange });

    manager.update({ musicVolume: 0.25, autoAdvance: true });
    expect(manager.settings.musicVolume).toBe(0.25);
    expect(manager.settings.autoAdvance).toBe(true);
    expect(store.snapshot()).toMatchObject({ musicVolume: 0.25, autoAdvance: true });
    expect(onChange).toHaveBeenCalledWith(manager.settings);

    const reloaded = createSettingsManager({ store });
    expect(reloaded.settings.musicVolume).toBe(0.25);
    expect(reloaded.settings.autoAdvance).toBe(true);
  });

  it('lets persisted settings win over story defaults', () => {
    const store = createMemorySettingsStore({ textSpeed: 'slow', autoAdvance: true });
    const manager = createSettingsManager({ store, initial: { textSpeed: 'fast' } });
    expect(manager.settings.textSpeed).toBe('slow');
    expect(manager.settings.autoAdvance).toBe(true);
  });

  it('resets to defaults and clears the store', () => {
    const store = createMemorySettingsStore();
    const manager = createSettingsManager({ store });
    manager.update({ muted: true });
    manager.reset();
    expect(manager.settings).toEqual(DEFAULT_SETTINGS);
    expect(store.snapshot()).toBeNull();
  });

  it('round-trips through a web storage adapter', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem(key: string): string | null {
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string): void {
        values.set(key, value);
      },
      removeItem(key: string): void {
        values.delete(key);
      },
    };
    const store = createWebSettingsStore(storage);
    const manager = createSettingsManager({ store });
    manager.update({ sfxVolume: 0.4, skipRead: true });

    const reloaded = createSettingsManager({ store: createWebSettingsStore(storage) });
    expect(reloaded.settings.sfxVolume).toBe(0.4);
    expect(reloaded.settings.skipRead).toBe(true);

    reloaded.reset();
    expect(values.size).toBe(0);
  });

  it('survives corrupt storage data', () => {
    const storage = {
      getItem(): string | null {
        return '{not json';
      },
      setItem(): void {},
      removeItem(): void {},
    };
    expect(createWebSettingsStore(storage).load()).toBeNull();
  });

  it('supports unsubscribing from changes', () => {
    const manager = createSettingsManager();
    const listener = vi.fn();
    const unsubscribe = manager.subscribe(listener);
    manager.update({ muted: true });
    unsubscribe();
    manager.update({ muted: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
