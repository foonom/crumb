import { applySetCommand, evaluateCondition } from './conditions';
import { CrumbRuntimeError, RuntimeCodes } from './errors';
import { pushCapped, truncateAfter } from './history';
import { createMemoryProgressStore } from './progress';
import { randomAt } from './rng';
import {
  type ChoiceInstruction,
  compileStory,
  isBlockingCommand,
  type RuntimeScene,
  type RuntimeStory,
} from './runner';
import {
  cloneStageState,
  cloneStoryState,
  createStageState,
  createStoryState,
  jsonTypeOf,
} from './state';
import type {
  BacklogEntry,
  ChoicePresentation,
  ComponentPresentation,
  EndPresentation,
  HandlerContext,
  JsonValue,
  NarratePresentation,
  Presentation,
  PresentedChoiceOption,
  ProgressStore,
  SaveData,
  SayPresentation,
  Session,
  SessionEvent,
  SessionListener,
  SessionOptions,
  SessionSnapshot,
  SourceLocation,
  SpriteState,
  StageState,
  StoryContext,
  StoryDefinition,
  StoryState,
  TimelineEntry,
} from './types';

const DEFAULT_TIMELINE_CAP = 100;
const DEFAULT_BACKLOG_CAP = 200;
const MAX_STEPS_PER_RUN = 100_000;

export interface SessionRestore {
  state: StoryState;
  stage: StageState;
  timeline: TimelineEntry[];
  backlog: BacklogEntry[];
}

interface VisibleChoice {
  to: string;
  effectScene: string | undefined;
  disabled: boolean;
}

type PendingHandlerAction =
  | { kind: 'goto'; scene: string }
  | { kind: 'end'; endingId: string }
  | { kind: 'component'; name: string; props: JsonValue };

function defaultSeed(): number {
  return (Math.random() * 0x1_0000_0000) >>> 0;
}

export function createSession(story: StoryDefinition, options: SessionOptions = {}): Session {
  return createSessionInternal(story, options);
}

/** Restore a session from serialized state. Used by load and tests. */
export function createSessionFromRestore(
  story: StoryDefinition,
  restore: SessionRestore,
  options: SessionOptions = {},
): Session {
  return createSessionInternal(story, options, restore);
}

function createSessionInternal(
  story: StoryDefinition,
  options: SessionOptions,
  restore?: SessionRestore,
): Session {
  const runtime: RuntimeStory = compileStory(story);
  const rewindMode = options.rewind ?? story.player.rewind;
  const timelineCap = Math.max(0, options.timelineCap ?? DEFAULT_TIMELINE_CAP);
  const backlogCap = Math.max(0, options.backlogCap ?? DEFAULT_BACKLOG_CAP);
  const progress: ProgressStore = options.progress ?? createMemoryProgressStore();
  const listeners = new Set<SessionListener>();

  let state: StoryState = restore
    ? cloneStoryState(restore.state)
    : createStoryState(story, options.seed ?? defaultSeed());
  let stage: StageState = restore ? cloneStageState(restore.stage) : createStageState();
  let timeline: TimelineEntry[] = restore ? structuredClone(restore.timeline) : [];
  let backlog: BacklogEntry[] = restore ? structuredClone(restore.backlog) : [];

  let current: Presentation | null = null;
  let currentChoices: VisibleChoice[] = [];
  let currentTimelineId: number | null = null;
  let pendingEvents: SessionEvent[] = [];
  let started = false;
  let restoring = false;
  let presentFromTimeline = false;
  let pending: PendingHandlerAction | null = null;

  let nextPresentationId = 1;
  let nextBacklogId = backlog.reduce((maximum, entry) => Math.max(maximum, entry.id), 0) + 1;
  let nextTimelineId = timeline.reduce((maximum, entry) => Math.max(maximum, entry.id), 0) + 1;

  const sceneSeenKey = (scene: string): string => `scene:${scene}`;
  const textSeenKey = (scene: string, pc: number): string => `text:${scene}:${pc}`;

  function random(): number {
    const value = randomAt(state.rng.seed, state.rng.counter);
    state.rng.counter += 1;
    return value;
  }

  function chance(probability: number): boolean {
    if (!Number.isFinite(probability)) {
      throw new CrumbRuntimeError(
        'chance() requires a finite probability.',
        RuntimeCodes.typeError,
      );
    }
    return random() < Math.min(Math.max(probability, 0), 1);
  }

  function seen(scene: string): boolean {
    return progress.isSeen(sceneSeenKey(scene)) || (state.visited[scene] ?? 0) > 0;
  }

  const context: StoryContext = {
    get vars() {
      return state.vars;
    },
    get visited() {
      return state.visited;
    },
    random,
    chance,
    seen,
  };

  const handlerContext: HandlerContext = {
    get vars() {
      return state.vars;
    },
    get visited() {
      return state.visited;
    },
    random,
    chance,
    seen,
    set(name, value, op = '=') {
      applySetCommand({ type: 'set', name, op, value }, context);
    },
    goto(scene) {
      pending = { kind: 'goto', scene };
    },
    end(endingId) {
      pending = { kind: 'end', endingId };
    },
    showComponent(name, props) {
      pending = { kind: 'component', name, props: props ?? {} };
    },
  };

  function authorSceneOf(sceneId: string): string {
    return runtime.scenes.get(sceneId)?.authorScene ?? sceneId;
  }

  function getRuntimeScene(sceneId: string): RuntimeScene {
    const scene = runtime.scenes.get(sceneId);
    if (!scene) {
      throw new CrumbRuntimeError(`Unknown scene "${sceneId}".`, RuntimeCodes.missingScene, {
        scene: sceneId,
      });
    }
    return scene;
  }

  function enterScene(sceneId: string, countVisit: boolean): void {
    const scene = getRuntimeScene(sceneId);
    state.scene = sceneId;
    state.pc = 0;
    if (countVisit && !scene.synthetic) {
      state.visited[scene.authorScene] = (state.visited[scene.authorScene] ?? 0) + 1;
      progress.markSeen(sceneSeenKey(scene.authorScene));
    }
  }

  function addBacklog(entry: Omit<BacklogEntry, 'id'>): void {
    if (backlogCap === 0) {
      return;
    }
    pushCapped(backlog, { id: nextBacklogId, ...entry }, backlogCap);
    nextBacklogId += 1;
  }

  function presentNarrate(text: string, source?: SourceLocation): void {
    const scene = authorSceneOf(state.scene);
    const seen = progress.isSeen(textSeenKey(scene, state.pc));
    const presentation: NarratePresentation = {
      kind: 'narrate',
      id: `p${nextPresentationId}`,
      text,
      seen,
      ...(source === undefined ? {} : { source }),
    };
    nextPresentationId += 1;
    current = presentation;
    if (!restoring) {
      progress.markSeen(textSeenKey(scene, state.pc));
      addBacklog({ kind: 'narrate', scene, text });
    }
  }

  function presentSay(speaker: string, text: string, source?: SourceLocation): void {
    const scene = authorSceneOf(state.scene);
    const seen = progress.isSeen(textSeenKey(scene, state.pc));
    const presentation: SayPresentation = {
      kind: 'say',
      id: `p${nextPresentationId}`,
      speaker,
      text,
      seen,
      ...(source === undefined ? {} : { source }),
    };
    nextPresentationId += 1;
    current = presentation;
    if (!restoring) {
      progress.markSeen(textSeenKey(scene, state.pc));
      addBacklog({ kind: 'say', scene, text, speaker });
    }
  }

  function presentEnd(endingId: string, source?: SourceLocation): void {
    const presentation: EndPresentation = {
      kind: 'end',
      id: `p${nextPresentationId}`,
      endingId,
      ...(source === undefined ? {} : { source }),
    };
    nextPresentationId += 1;
    current = presentation;
    if (!restoring) {
      addBacklog({ kind: 'end', scene: authorSceneOf(state.scene), text: endingId });
    }
  }

  function presentComponent(name: string, props: JsonValue, source?: SourceLocation): void {
    const presentation: ComponentPresentation = {
      kind: 'component',
      id: `p${nextPresentationId}`,
      name,
      props,
      ...(source === undefined ? {} : { source }),
    };
    nextPresentationId += 1;
    current = presentation;
  }

  function recordChoiceTimeline(): number | null {
    if (rewindMode !== 'choices' || timelineCap === 0) {
      return null;
    }

    if (presentFromTimeline) {
      presentFromTimeline = false;
      const last = timeline[timeline.length - 1];
      if (last && last.scene === state.scene && last.pc === state.pc) {
        return last.id;
      }
    }

    const entry: TimelineEntry = {
      id: nextTimelineId,
      kind: 'choice',
      scene: state.scene,
      pc: state.pc,
      state: cloneStoryState(state),
      stage: cloneStageState(stage),
    };
    nextTimelineId += 1;
    pushCapped(timeline, entry, timelineCap);
    return entry.id;
  }

  function presentChoice(instruction: ChoiceInstruction): void {
    const candidates = instruction.command.options.map((option, runtimeIndex) => {
      const disabled = option.when === undefined ? false : !evaluateCondition(option.when, context);
      return { option, runtimeIndex, disabled };
    });
    const visible = story.player.showUnavailableChoices
      ? candidates
      : candidates.filter((candidate) => !candidate.disabled);

    if (visible.length === 0) {
      throw new CrumbRuntimeError(
        `Choice in scene "${authorSceneOf(state.scene)}" has no available options.`,
        RuntimeCodes.noChoice,
        { scene: authorSceneOf(state.scene) },
      );
    }

    const timelineId = restoring
      ? ([...timeline]
          .reverse()
          .find((entry) => entry.scene === state.scene && entry.pc === state.pc)?.id ?? null)
      : recordChoiceTimeline();
    currentTimelineId = timelineId;

    currentChoices = visible.map(({ option, runtimeIndex, disabled }) => ({
      to: option.to,
      effectScene: instruction.effectScenes[runtimeIndex],
      disabled,
    }));

    const options: PresentedChoiceOption[] = visible.map(({ option, disabled }) => ({
      text: option.text,
      to: option.to,
      ...(disabled ? { disabled: true } : {}),
    }));

    const presentation: ChoicePresentation = {
      kind: 'choice',
      id: `p${nextPresentationId}`,
      options,
      ...(instruction.command.source === undefined ? {} : { source: instruction.command.source }),
    };
    nextPresentationId += 1;
    current = presentation;

    if (!restoring) {
      addBacklog({
        kind: 'choice',
        scene: authorSceneOf(state.scene),
        text: options.map((option) => option.text).join(' / '),
        ...(timelineId === null ? {} : { timelineId }),
      });
    }
  }

  function executeHandler(name: string): PendingHandlerAction | null {
    const handler = story.handlers?.[name];
    if (!handler) {
      throw new CrumbRuntimeError(`Unknown handler "${name}".`, RuntimeCodes.invalidOperation, {
        handler: name,
      });
    }
    pending = null;
    handler(handlerContext);
    const action = pending;
    pending = null;
    return action;
  }

  function run(): void {
    let steps = 0;
    while (true) {
      steps += 1;
      if (steps > MAX_STEPS_PER_RUN) {
        throw new CrumbRuntimeError(
          `Scene "${authorSceneOf(state.scene)}" exceeded ${MAX_STEPS_PER_RUN} instant commands.`,
          RuntimeCodes.invalidOperation,
        );
      }

      const scene = getRuntimeScene(state.scene);
      const instruction = scene.instructions[state.pc];
      if (!instruction) {
        throw new CrumbRuntimeError(
          `Scene "${scene.authorScene}" fell off the end without a choice, goto, or end.`,
          RuntimeCodes.deadEnd,
          { scene: scene.authorScene, pc: state.pc },
        );
      }

      if (instruction.kind === 'jump') {
        state.pc = instruction.target;
        continue;
      }
      if (instruction.kind === 'jumpIfFalse') {
        state.pc = evaluateCondition(instruction.condition, context)
          ? state.pc + 1
          : instruction.target;
        continue;
      }
      if (instruction.kind === 'choice') {
        presentChoice(instruction);
        return;
      }

      const command = instruction.command;
      if (isBlockingCommand(command)) {
        switch (command.type) {
          case 'narrate':
            presentNarrate(command.text, command.source);
            return;
          case 'say':
            presentSay(command.speaker, command.text, command.source);
            return;
          case 'custom':
            presentComponent(command.name, command.props ?? {}, command.source);
            return;
          case 'end':
            presentEnd(command.endingId, command.source);
            return;
        }
      }

      switch (command.type) {
        case 'set':
          applySetCommand(command, context);
          state.pc += 1;
          break;
        case 'goto':
          enterScene(command.to, true);
          break;
        case 'bg':
          stage = { ...stage, background: command.asset };
          state.pc += 1;
          break;
        case 'music':
          stage = { ...stage, music: { asset: command.asset, loop: command.loop } };
          state.pc += 1;
          break;
        case 'sfx':
          pendingEvents.push({
            type: 'sfx',
            asset: command.asset,
            ...(command.source === undefined ? {} : { source: command.source }),
          });
          state.pc += 1;
          break;
        case 'wait':
          state.pc += 1;
          break;
        case 'stopMusic':
          stage = { ...stage, music: null };
          state.pc += 1;
          break;
        case 'show': {
          const sprite: SpriteState = {
            position: command.position,
            ...(command.expression === undefined ? {} : { expression: command.expression }),
          };
          stage = { ...stage, sprites: { ...stage.sprites, [command.character]: sprite } };
          state.pc += 1;
          break;
        }
        case 'hide': {
          const sprites = { ...stage.sprites };
          delete sprites[command.character];
          stage = { ...stage, sprites };
          state.pc += 1;
          break;
        }
        case 'run': {
          const action = executeHandler(command.handler);
          if (!action) {
            state.pc += 1;
            break;
          }
          if (action.kind === 'goto') {
            enterScene(action.scene, true);
            break;
          }
          if (action.kind === 'end') {
            presentEnd(action.endingId, command.source);
            return;
          }
          presentComponent(action.name, action.props, command.source);
          return;
        }
      }
    }
  }

  function notify(): void {
    if (listeners.size === 0) {
      pendingEvents = [];
      return;
    }
    const snapshot = takeSnapshot();
    pendingEvents = [];
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  }

  function takeSnapshot(): SessionSnapshot {
    return {
      current: current === null ? null : structuredClone(current),
      state: cloneStoryState(state),
      stage: cloneStageState(stage),
      timeline: structuredClone(timeline),
      backlog: structuredClone(backlog),
      events: structuredClone(pendingEvents),
    };
  }

  function presentRestoredInstruction(): void {
    const scene = getRuntimeScene(state.scene);
    const instruction = scene.instructions[state.pc];
    if (!instruction) {
      throw new CrumbRuntimeError(
        `Save points at missing command ${state.pc} in scene "${scene.authorScene}".`,
        RuntimeCodes.corruptSave,
      );
    }

    if (instruction.kind !== 'command') {
      if (instruction.kind === 'choice') {
        presentChoice(instruction);
        return;
      }
      run();
      return;
    }

    const command = instruction.command;
    if (!isBlockingCommand(command)) {
      run();
      return;
    }

    switch (command.type) {
      case 'narrate':
        presentNarrate(command.text, command.source);
        break;
      case 'say':
        presentSay(command.speaker, command.text, command.source);
        break;
      case 'custom':
        presentComponent(command.name, command.props ?? {}, command.source);
        break;
      case 'end':
        presentEnd(command.endingId, command.source);
        break;
    }
  }

  function start(): void {
    if (started) {
      return;
    }
    started = true;
    enterScene(story.start, true);
    run();
    notify();
  }

  function advance(): void {
    if (!started) {
      start();
      return;
    }
    if (current === null) {
      throw new CrumbRuntimeError('No presentation to advance.', RuntimeCodes.invalidOperation);
    }
    if (current.kind === 'choice') {
      throw new CrumbRuntimeError(
        'A choice must be resolved with choose(index).',
        RuntimeCodes.invalidChoice,
      );
    }
    if (current.kind === 'end') {
      return;
    }

    state.pc += 1;
    current = null;
    currentChoices = [];
    run();
    notify();
  }

  function choose(index: number): void {
    if (current === null || current.kind !== 'choice') {
      throw new CrumbRuntimeError(
        `Cannot choose option ${index}; no choice is presented.`,
        RuntimeCodes.invalidChoice,
      );
    }
    const choice = currentChoices[index];
    if (!choice) {
      throw new CrumbRuntimeError(
        `Choice index ${index} is out of range (0-${currentChoices.length - 1}).`,
        RuntimeCodes.invalidChoice,
        { index, options: currentChoices.length },
      );
    }
    if (choice.disabled) {
      throw new CrumbRuntimeError(
        `Choice index ${index} is unavailable.`,
        RuntimeCodes.invalidChoice,
        { index },
      );
    }

    if (currentTimelineId !== null) {
      const entry = timeline.find((candidate) => candidate.id === currentTimelineId);
      if (entry) {
        entry.selected = index;
      }
    }

    current = null;
    currentChoices = [];
    if (choice.effectScene) {
      enterScene(choice.effectScene, false);
    } else {
      enterScene(choice.to, true);
    }
    run();
    notify();
  }

  function rewindTo(timelineId: number): void {
    if (rewindMode === 'off') {
      throw new CrumbRuntimeError(
        'Rewind is disabled for this story.',
        RuntimeCodes.invalidOperation,
      );
    }
    const index = timeline.findIndex((entry) => entry.id === timelineId);
    if (index < 0) {
      throw new CrumbRuntimeError(
        `Timeline entry ${timelineId} is no longer available.`,
        RuntimeCodes.invalidOperation,
        { timelineId },
      );
    }
    const entry = timeline[index] as TimelineEntry;

    state = cloneStoryState(entry.state);
    stage = cloneStageState(entry.stage);
    timeline = truncateAfter(timeline, index);
    delete (timeline[index] as TimelineEntry).selected;

    const backlogIndex = backlog.findIndex((candidate) => candidate.timelineId === timelineId);
    if (backlogIndex >= 0) {
      backlog = backlog.slice(0, backlogIndex);
    }

    current = null;
    currentChoices = [];
    currentTimelineId = null;
    presentFromTimeline = true;
    run();

    if (current === null || (current as Presentation).kind !== 'choice') {
      throw new CrumbRuntimeError(
        `Timeline entry ${timelineId} did not restore a choice.`,
        RuntimeCodes.invalidOperation,
      );
    }

    notify();
    options.onRewind?.(takeSnapshot());
  }

  function serialize(): SaveData {
    return {
      formatVersion: 1 as const,
      storyId: story.id,
      storyVersion: story.version,
      savedAt: new Date().toISOString(),
      state: cloneStoryState(state),
      stage: cloneStageState(stage),
      timeline: structuredClone(timeline),
      backlog: structuredClone(backlog),
    };
  }

  function subscribe(listener: SessionListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  if (restore) {
    started = true;
    restoring = true;
    presentRestoredInstruction();
    restoring = false;
  }

  return {
    start,
    get current() {
      return current;
    },
    get state() {
      return state;
    },
    get stage() {
      return stage;
    },
    get timeline() {
      return timeline;
    },
    get backlog() {
      return backlog;
    },
    get context() {
      return context;
    },
    advance,
    choose,
    rewindTo,
    serialize,
    subscribe,
  };
}

/** Used by the headless harness to describe a presentation compactly. */
export function presentationText(presentation: Presentation | null): string {
  if (!presentation) {
    return '';
  }
  switch (presentation.kind) {
    case 'narrate':
    case 'say':
      return presentation.text;
    case 'choice':
      return presentation.options.map((option) => option.text).join(' / ');
    case 'component':
      return presentation.name;
    case 'end':
      return presentation.endingId;
  }
}

export function describeStage(stage: StageState): string {
  const sprites = Object.entries(stage.sprites)
    .map(([character, sprite]) => `${character}:${sprite.position}`)
    .join(',');
  return `${stage.background ?? 'none'}|${stage.music?.asset ?? 'none'}|${sprites}`;
}

export function describeValue(value: JsonValue): string {
  return `${jsonTypeOf(value)}:${JSON.stringify(value)}`;
}
