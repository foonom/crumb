import type {
  PlayerConfig,
  ProgressStore,
  SaveStore,
  Session,
  SessionOptions,
  StoryDefinition,
} from '@crumb/core';
import { createMemoryProgressStore, createMemorySaveStore, createSession } from '@crumb/core';

import { createDomRenderer, type PlayerRenderer } from './renderer';

export interface PlayerOptions {
  story: StoryDefinition;
  mount: HTMLElement;
  saveStore?: SaveStore;
  progressStore?: ProgressStore;
  config?: Partial<PlayerConfig>;
  seed?: number;
  timelineCap?: number;
  backlogCap?: number;
}

export interface Player {
  readonly element: HTMLElement;
  readonly session: Session;
  readonly renderer: PlayerRenderer;
  readonly config: PlayerConfig;
  readonly saveStore: SaveStore;
  readonly progressStore: ProgressStore;
  unmount(): void;
}

export function createPlayer(options: PlayerOptions): Player {
  const { story, mount } = options;
  const config: PlayerConfig = { ...story.player, ...(options.config ?? {}) };
  const resolvedStory: StoryDefinition = { ...story, player: config };
  const saveStore = options.saveStore ?? createMemorySaveStore();
  const progressStore = options.progressStore ?? createMemoryProgressStore();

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

  const renderer = createDomRenderer({
    mount,
    theme: config.presentation,
    characters: story.characters,
    textSpeed: config.textSpeed,
    onAdvance: advance,
    onChoose: choose,
  });

  const unsubscribe = session.subscribe((snapshot) => {
    if (!destroyed) {
      renderer.render(snapshot);
    }
  });

  try {
    session.start();
  } catch (error) {
    destroyed = true;
    unsubscribe();
    renderer.destroy();
    throw error;
  }

  function unmount(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    unsubscribe();
    renderer.destroy();
  }

  return {
    element: renderer.element,
    session,
    renderer,
    config,
    saveStore,
    progressStore,
    unmount,
  };
}

export type { PlayerRenderer, RendererHandlers, RendererOptions } from './renderer';
export { createDomRenderer } from './renderer';
