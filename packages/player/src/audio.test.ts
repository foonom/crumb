import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AudioTrack, createAudioManager } from './audio';
import { DEFAULT_SETTINGS } from './settings';

class FakeTrack implements AudioTrack {
  src: string;
  loop = false;
  volume = 1;
  currentTime = 0;
  paused = true;
  play = vi.fn(() => {
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => {
    this.paused = true;
  });

  constructor(src: string) {
    this.src = src;
  }
}

function setup(settings = { masterVolume: 1, musicVolume: 0.8, sfxVolume: 0.5, muted: false }) {
  const tracks: FakeTrack[] = [];
  const manager = createAudioManager({
    settings,
    createTrack(src) {
      const track = new FakeTrack(src);
      tracks.push(track);
      return track;
    },
    resolveAsset(asset) {
      return `/audio/${asset}.ogg`;
    },
  });
  return { manager, tracks };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('audio manager', () => {
  it('plays looping background music with effective volume', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme');

    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.src).toBe('/audio/theme.ogg');
    expect(tracks[0]?.loop).toBe(true);
    expect(tracks[0]?.volume).toBeCloseTo(0.8);
    expect(tracks[0]?.play).toHaveBeenCalledTimes(1);
    expect(manager.musicAsset).toBe('theme');
  });

  it('does not restart music that is already playing', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme');
    manager.playMusic('theme', { loop: false });

    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.loop).toBe(false);
    expect(tracks[0]?.play).toHaveBeenCalledTimes(1);
  });

  it('defers playback until the first gesture unlocks audio', () => {
    const { manager, tracks } = setup();
    manager.playMusic('theme');
    expect(manager.unlocked).toBe(false);
    expect(tracks[0]?.play).not.toHaveBeenCalled();

    manager.unlock();
    expect(manager.unlocked).toBe(true);
    expect(tracks[0]?.play).toHaveBeenCalledTimes(1);
  });

  it('stops and starts music from stage state', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.applyStage({ asset: 'theme', loop: true });
    expect(tracks[0]?.play).toHaveBeenCalledTimes(1);
    expect(manager.musicAsset).toBe('theme');

    manager.applyStage(null);
    expect(tracks[0]?.pause).toHaveBeenCalledTimes(1);
    expect(manager.musicAsset).toBeNull();
  });

  it('fades music in and out', () => {
    vi.useFakeTimers();
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme', { fadeMs: 100 });
    expect(tracks[0]?.volume).toBe(0);

    vi.advanceTimersByTime(200);
    expect(tracks[0]?.volume).toBeCloseTo(0.8);

    manager.stopMusic(100);
    vi.advanceTimersByTime(200);
    expect(tracks[0]?.volume).toBe(0);
    expect(tracks[0]?.pause).toHaveBeenCalled();
    expect(manager.musicAsset).toBeNull();
  });

  it('applies volume changes and mute to the current music', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme');

    manager.updateSettings({ masterVolume: 0.5, musicVolume: 0.5 });
    expect(tracks[0]?.volume).toBeCloseTo(0.25);

    manager.updateSettings({ muted: true });
    expect(tracks[0]?.volume).toBe(0);

    manager.updateSettings({ muted: false });
    expect(tracks[0]?.volume).toBeCloseTo(0.25);
  });

  it('plays one-shot sound effects without changing music', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme');
    manager.playSfx('door');

    expect(tracks).toHaveLength(2);
    expect(tracks[1]?.src).toBe('/audio/door.ogg');
    expect(tracks[1]?.loop).toBe(false);
    expect(tracks[1]?.volume).toBeCloseTo(0.5);
    expect(tracks[1]?.play).toHaveBeenCalledTimes(1);
    expect(manager.musicAsset).toBe('theme');
  });

  it('pauses and resumes music', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('theme');
    manager.pause();
    expect(tracks[0]?.pause).toHaveBeenCalledTimes(1);

    manager.resume();
    expect(tracks[0]?.play).toHaveBeenCalledTimes(2);
  });

  it('replaces music and cleans up on destroy', () => {
    const { manager, tracks } = setup();
    manager.unlock();
    manager.playMusic('one');
    manager.playMusic('two');
    expect(tracks[0]?.pause).toHaveBeenCalled();
    expect(tracks[1]?.play).toHaveBeenCalled();

    manager.destroy();
    expect(tracks[1]?.pause).toHaveBeenCalled();
    expect(manager.musicAsset).toBeNull();
    expect(() => manager.destroy()).not.toThrow();
  });

  it('uses defaults when no settings are provided', () => {
    const tracks: FakeTrack[] = [];
    const manager = createAudioManager({
      createTrack(src) {
        const track = new FakeTrack(src);
        tracks.push(track);
        return track;
      },
    });
    manager.unlock();
    manager.playMusic('theme');
    expect(tracks[0]?.volume).toBeCloseTo(
      DEFAULT_SETTINGS.masterVolume * DEFAULT_SETTINGS.musicVolume,
    );
  });
});
