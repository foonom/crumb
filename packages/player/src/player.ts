import type {
  PlayerConfig,
  ProgressStore,
  SaveStore,
  Session,
  SessionOptions,
  StoryDefinition,
} from '@crumb/core';
import { createMemoryProgressStore, createMemorySaveStore, createSession } from '@crumb/core';

import { type AudioManager, type AudioManagerOptions, createAudioManager } from './audio';
import { type AdvanceMode, createAutoAdvance } from './auto';
import { createDomRenderer, type PlayerRenderer } from './renderer';
import { createSettingsManager, type SettingsManager, type SettingsStore } from './settings';

export interface PlayerOptions {
  story: StoryDefinition;
  mount: HTMLElement;
  saveStore?: SaveStore;
  progressStore?: ProgressStore;
  settingsStore?: SettingsStore;
  config?: Partial<PlayerConfig>;
  seed?: number;
  timelineCap?: number;
  backlogCap?: number;
  /** Inject a prepared audio manager (for tests or host-specific playback). */
  audio?: AudioManager;
  audioOptions?: AudioManagerOptions;
}

export interface Player {
  readonly element: HTMLElement;
  readonly session: Session;
  readonly renderer: PlayerRenderer;
  readonly config: PlayerConfig;
  readonly saveStore: SaveStore;
  readonly progressStore: ProgressStore;
  readonly settings: SettingsManager;
  readonly audio: AudioManager;
  readonly autoMode: AdvanceMode;
  setAutoMode(mode: AdvanceMode): void;
  unmount(): void;
}

export function createPlayer(options: PlayerOptions): Player {
  const { story, mount } = options;
  const config: PlayerConfig = { ...story.player, ...(options.config ?? {}) };
  const resolvedStory: StoryDefinition = { ...story, player: config };
  const saveStore = options.saveStore ?? createMemorySaveStore();
  const progressStore = options.progressStore ?? createMemoryProgressStore();

  const settings = createSettingsManager({
    ...(options.settingsStore === undefined ? {} : { store: options.settingsStore }),
    initial: {
      textSpeed: config.textSpeed,
      autoAdvance: config.autoAdvance,
    },
  });
  const audio =
    options.audio ??
    createAudioManager({
      ...(options.audioOptions ?? {}),
      settings: settings.settings,
    });
  const ownsAudio = options.audio === undefined;

  const sessionOptions: SessionOptions = { progress: progressStore };
  if (options.seed !== undefined) {
    sessionOptions.seed = options.seed;
  }
  if (options.timelineCap !== undefined) {
    sessionOptions.timelineCap = options.timelineCap;
  }
  if (options.backlogCap !== undefined) {
    sessionOptions.backlogCap = options.backlogCap;
  }

  const session = createSession(resolvedStory, sessionOptions);
  let destroyed = false;

  function advance(): void {
    if (destroyed) {
      return;
    }
    const current = session.current;
    if (current === null || current.kind === 'choice' || current.kind === 'end') {
      return;
    }
    session.advance();
  }

  function choose(index: number): void {
    if (destroyed) {
      return;
    }
    if (session.current?.kind !== 'choice') {
      return;
    }
    session.choose(index);
  }

  const auto = createAutoAdvance({
    advance,
    getDelayMs: () => settings.settings.autoDelayMs,
    completeReveal: () => {
      renderer.completeReveal();
    },
    onSkipStop: () => {
      settings.update({ skipRead: false });
    },
  });

  const renderer = createDomRenderer({
    mount,
    theme: config.presentation,
    characters: story.characters,
    textSpeed: config.textSpeed,
    onAdvance: advance,
    onChoose: choose,
    onRevealComplete: () => {
      auto.revealComplete();
    },
  });

  function applyAutoMode(): void {
    const current = settings.settings;
    const mode: AdvanceMode = current.skipRead ? 'skip' : current.autoAdvance ? 'auto' : 'off';
    auto.setMode(mode);
  }

  function applySettings(): void {
    const current = settings.settings;
    audio.updateSettings(current);
    renderer.setTextSpeed(current.skipRead ? 'instant' : current.textSpeed);
    applyAutoMode();
  }

  const unsubscribeSettings = settings.subscribe(applySettings);
  applySettings();

  const unsubscribe = session.subscribe((snapshot) => {
    if (destroyed) {
      return;
    }
    audio.applyStage(snapshot.stage.music);
    for (const event of snapshot.events) {
      if (event.type === 'sfx') {
        audio.playSfx(event.asset);
      }
    }
    auto.render(snapshot);
    renderer.render(snapshot);
  });

  const root = renderer.element;
  function unlockAudio(): void {
    audio.unlock();
  }
  root.addEventListener('pointerdown', unlockAudio);
  root.addEventListener('keydown', unlockAudio);

  try {
    session.start();
  } catch (error) {
    destroyed = true;
    unsubscribe();
    unsubscribeSettings();
    root.removeEventListener('pointerdown', unlockAudio);
    root.removeEventListener('keydown', unlockAudio);
    auto.destroy();
    renderer.destroy();
    if (ownsAudio) {
      audio.destroy();
    }
    throw error;
  }

  function setAutoMode(mode: AdvanceMode): void {
    if (mode === 'auto') {
      settings.update({ autoAdvance: true, skipRead: false });
      return;
    }
    if (mode === 'skip') {
      settings.update({ autoAdvance: false, skipRead: true });
      return;
    }
    settings.update({ autoAdvance: false, skipRead: false });
  }

  function unmount(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    unsubscribe();
    unsubscribeSettings();
    root.removeEventListener('pointerdown', unlockAudio);
    root.removeEventListener('keydown', unlockAudio);
    auto.destroy();
    renderer.destroy();
    if (ownsAudio) {
      audio.destroy();
    }
  }

  return {
    element: renderer.element,
    session,
    renderer,
    config,
    saveStore,
    progressStore,
    settings,
    audio,
    get autoMode() {
      return auto.mode;
    },
    setAutoMode,
    unmount,
  };
}

export type { PlayerRenderer, RendererHandlers, RendererOptions } from './renderer';
export { createDomRenderer } from './renderer';
