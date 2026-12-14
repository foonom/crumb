import type {
  PlayerConfig,
  ProgressStore,
  SaveData,
  SaveStore,
  Session,
  SessionOptions,
  SessionSnapshot,
  StoryDefinition,
} from '@crumb/core';
import {
  createMemoryProgressStore,
  createMemorySaveStore,
  createSession,
  loadSession,
} from '@crumb/core';

import { type AudioManager, type AudioManagerOptions, createAudioManager } from './audio';
import { type AdvanceMode, createAutoAdvance } from './auto';
import { createDomRenderer, type PlayerRenderer } from './renderer';
import { createSettingsManager, type SettingsManager, type SettingsStore } from './settings';
import { createMenu } from './ui/menu';
import { createRewindDialog } from './ui/rewind-dialog';
import { AUTOSAVE_SLOT_ID, createSaveMenu } from './ui/save-menu';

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
  /** Autosave on every choice. Defaults to true. */
  autosave?: boolean;
  autosaveId?: string;
  /** Inject a prepared audio manager (for tests or host-specific playback). */
  audio?: AudioManager;
  audioOptions?: AudioManagerOptions;
  /** Map story asset ids (backgrounds, music, sounds) to URLs. */
  resolveAsset?: (asset: string) => string;
}

export interface Player {
  readonly element: HTMLElement;
  readonly story: StoryDefinition;
  readonly session: Session;
  readonly renderer: PlayerRenderer;
  readonly config: PlayerConfig;
  readonly saveStore: SaveStore;
  readonly progressStore: ProgressStore;
  readonly settings: SettingsManager;
  readonly audio: AudioManager;
  readonly autosaveId: string;
  readonly autoMode: AdvanceMode;
  setAutoMode(mode: AdvanceMode): void;
  serialize(): SaveData;
  saveSlot(slotId: string): Promise<void>;
  loadSlot(slotId: string): Promise<boolean>;
  autosave(): Promise<void>;
  load(data: SaveData): void;
  rewindTo(timelineId: number): void;
  /** Re-render the current snapshot without changing story state. */
  refresh(): void;
  /** Observe rendered snapshots, including after a load replaces the session. */
  subscribe(listener: (snapshot: SessionSnapshot) => void): () => void;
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
  const audioResolveAsset = options.audioOptions?.resolveAsset ?? options.resolveAsset;
  const audio =
    options.audio ??
    createAudioManager({
      ...(options.audioOptions ?? {}),
      ...(audioResolveAsset === undefined ? {} : { resolveAsset: audioResolveAsset }),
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

  const autosaveId = options.autosaveId ?? AUTOSAVE_SLOT_ID;
  const autosaveEnabled = options.autosave ?? true;
  const snapshotListeners = new Set<(snapshot: SessionSnapshot) => void>();
  let destroyed = false;

  let session = createSession(resolvedStory, sessionOptions);
  let unsubscribeSession: () => void = () => {};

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
    rewindEnabled: config.rewind !== 'off',
    onAdvance: advance,
    onChoose: choose,
    onRewind: requestRewind,
    onRevealComplete: () => {
      auto.revealComplete();
    },
    onMenu: () => {
      menu.openMenu();
    },
    ...(story.components === undefined ? {} : { components: story.components }),
    getComponentContext: () => session.context,
    ...(options.resolveAsset === undefined ? {} : { resolveBackground: options.resolveAsset }),
  });

  const saveMenu = createSaveMenu({
    store: saveStore,
    serialize: () => session.serialize(),
    onLoad(data) {
      load(data);
      renderer.closeModal();
    },
    onClose() {
      renderer.closeModal();
    },
  });

  const menu = createMenu({
    label: 'Menu',
    actions: [
      {
        id: 'save',
        label: 'Save / Load',
        onSelect() {
          renderer.openModal(saveMenu.element);
          void saveMenu.refresh();
        },
      },
      {
        id: 'backlog',
        label: 'Backlog',
        onSelect() {
          renderer.openBacklog();
        },
      },
    ],
  });
  renderer.element.append(menu.element);

  function applyAutoMode(): void {
    const current = settings.settings;
    const mode: AdvanceMode = current.skipRead ? 'skip' : current.autoAdvance ? 'auto' : 'off';
    auto.setMode(mode);
  }

  function applySettings(): void {
    const current = settings.settings;
    audio.updateSettings(current);
    renderer.setTextSpeed(current.skipRead ? 'instant' : current.textSpeed);
    renderer.element.style.setProperty('--crumb-text-scale', String(current.textScale));
    applyAutoMode();
  }

  const unsubscribeSettings = settings.subscribe(applySettings);
  applySettings();

  function snapshotOf(current: Session): SessionSnapshot {
    return {
      current: current.current,
      state: current.state,
      stage: current.stage,
      timeline: current.timeline,
      backlog: current.backlog,
      events: [],
    };
  }

  function handleSnapshot(snapshot: SessionSnapshot): void {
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
    for (const listener of [...snapshotListeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error('[crumb] player subscriber failed', error);
      }
    }

    if (autosaveEnabled && snapshot.current?.kind === 'choice') {
      void autosave().catch(() => {
        // Autosave must never interrupt play; the next choice retries.
      });
    }
  }

  function bindSession(next: Session): void {
    unsubscribeSession();
    session = next;
    unsubscribeSession = session.subscribe(handleSnapshot);
    handleSnapshot(snapshotOf(session));
  }

  function requestRewind(timelineId: number): void {
    if (destroyed || config.rewind === 'off') {
      return;
    }
    const entry = session.backlog.find((candidate) => candidate.timelineId === timelineId);
    if (!entry) {
      return;
    }
    const dialog = createRewindDialog({
      entry,
      onConfirm() {
        renderer.closeModal();
        dialog.destroy();
        session.rewindTo(timelineId);
      },
      onCancel() {
        renderer.closeModal();
        dialog.destroy();
      },
    });
    renderer.openModal(dialog.element);
    dialog.focus();
  }

  bindSession(session);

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
    unsubscribeSession();
    unsubscribeSettings();
    root.removeEventListener('pointerdown', unlockAudio);
    root.removeEventListener('keydown', unlockAudio);
    auto.destroy();
    menu.destroy();
    saveMenu.destroy();
    renderer.destroy();
    if (ownsAudio) {
      audio.destroy();
    }
    throw error;
  }

  function serialize(): SaveData {
    return session.serialize();
  }

  async function saveSlot(slotId: string): Promise<void> {
    await saveStore.write(slotId, session.serialize());
  }

  async function loadSlot(slotId: string): Promise<boolean> {
    const data = await saveStore.read(slotId);
    if (!data) {
      return false;
    }
    load(data);
    return true;
  }

  async function autosave(): Promise<void> {
    if (!autosaveEnabled || destroyed) {
      return;
    }
    await saveStore.write(autosaveId, session.serialize());
  }

  function load(data: SaveData): void {
    if (destroyed) {
      return;
    }
    bindSession(loadSession(resolvedStory, data, sessionOptions));
  }

  function rewindTo(timelineId: number): void {
    if (destroyed) {
      return;
    }
    session.rewindTo(timelineId);
  }

  function refresh(): void {
    if (destroyed) {
      return;
    }
    renderer.render(snapshotOf(session));
  }

  function subscribe(listener: (snapshot: SessionSnapshot) => void): () => void {
    snapshotListeners.add(listener);
    return () => {
      snapshotListeners.delete(listener);
    };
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
    unsubscribeSession();
    unsubscribeSettings();
    root.removeEventListener('pointerdown', unlockAudio);
    root.removeEventListener('keydown', unlockAudio);
    auto.destroy();
    menu.destroy();
    saveMenu.destroy();
    renderer.destroy();
    if (ownsAudio) {
      audio.destroy();
    }
  }

  return {
    get element() {
      return renderer.element;
    },
    story: resolvedStory,
    get session() {
      return session;
    },
    renderer,
    config,
    saveStore,
    progressStore,
    settings,
    audio,
    autosaveId,
    get autoMode() {
      return auto.mode;
    },
    setAutoMode,
    serialize,
    saveSlot,
    loadSlot,
    autosave,
    load,
    rewindTo,
    refresh,
    subscribe,
    unmount,
  };
}

export type { PlayerRenderer, RendererHandlers, RendererOptions } from './renderer';
export { createDomRenderer } from './renderer';
