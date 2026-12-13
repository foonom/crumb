import { CrumbRuntimeError, RuntimeCodes } from './errors';
import { compileStory } from './runner';
import { createSessionFromRestore, type SessionRestore } from './session';
import type {
  BacklogEntry,
  Diagnostic,
  JsonValue,
  SaveData,
  SaveSlotInfo,
  SaveStore,
  Session,
  SessionOptions,
  StageState,
  StoryDefinition,
  StoryState,
  TimelineEntry,
} from './types';

export interface LoadSessionOptions extends SessionOptions {
  onDiagnostic?: (diagnostic: Diagnostic) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 100) {
    return false;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, depth + 1));
  }
  if (isRecord(value)) {
    return Object.values(value).every((item) => isJsonValue(item, depth + 1));
  }
  return false;
}

function saveError(message: string): Diagnostic {
  return { severity: 'error', code: 'CRB102', message };
}

function saveWarning(message: string): Diagnostic {
  return { severity: 'warning', code: 'CRB102', message };
}

function validateState(
  value: unknown,
  diagnostics: Diagnostic[],
  label: string,
): value is StoryState {
  if (!isRecord(value)) {
    diagnostics.push(saveError(`${label}.state must be an object.`));
    return false;
  }
  let valid = true;
  if (typeof value.scene !== 'string' || value.scene.length === 0) {
    diagnostics.push(saveError(`${label}.state.scene must be a scene ID.`));
    valid = false;
  }
  if (!isInteger(value.pc)) {
    diagnostics.push(saveError(`${label}.state.pc must be a non-negative integer.`));
    valid = false;
  }
  if (!isRecord(value.vars) || !Object.values(value.vars).every((item) => isJsonValue(item))) {
    diagnostics.push(saveError(`${label}.state.vars must contain JSON-compatible values.`));
    valid = false;
  }
  if (
    !isRecord(value.visited) ||
    !Object.values(value.visited).every((count) => isInteger(count))
  ) {
    diagnostics.push(saveError(`${label}.state.visited must map scene IDs to counts.`));
    valid = false;
  }
  if (!isRecord(value.rng) || !isInteger(value.rng.seed) || !isInteger(value.rng.counter)) {
    diagnostics.push(saveError(`${label}.state.rng must contain seed and counter.`));
    valid = false;
  }
  return valid;
}

function validateStage(
  value: unknown,
  diagnostics: Diagnostic[],
  label: string,
): value is StageState {
  if (!isRecord(value)) {
    diagnostics.push(saveError(`${label}.stage must be an object.`));
    return false;
  }
  let valid = true;
  if (value.background !== null && typeof value.background !== 'string') {
    diagnostics.push(saveError(`${label}.stage.background must be a string or null.`));
    valid = false;
  }
  if (value.music !== null) {
    if (
      !isRecord(value.music) ||
      typeof value.music.asset !== 'string' ||
      typeof value.music.loop !== 'boolean'
    ) {
      diagnostics.push(saveError(`${label}.stage.music must contain an asset and loop flag.`));
      valid = false;
    }
  }
  if (!isRecord(value.sprites)) {
    diagnostics.push(saveError(`${label}.stage.sprites must be an object.`));
    return false;
  }
  for (const [character, sprite] of Object.entries(value.sprites)) {
    if (
      !isRecord(sprite) ||
      !['left', 'center', 'right'].includes(sprite.position as string) ||
      (sprite.expression !== undefined && typeof sprite.expression !== 'string')
    ) {
      diagnostics.push(
        saveError(`${label}.stage.sprites.${character} must have a valid position.`),
      );
      valid = false;
    }
  }
  return valid;
}

function validateTimeline(
  value: unknown,
  diagnostics: Diagnostic[],
  runtimeScenes: ReadonlyMap<string, { instructions: readonly unknown[] }> | undefined,
): value is TimelineEntry[] {
  if (!Array.isArray(value)) {
    diagnostics.push(saveError('timeline must be an array.'));
    return false;
  }
  let valid = true;
  for (const [index, entry] of value.entries()) {
    const label = `timeline[${index}]`;
    if (!isRecord(entry)) {
      diagnostics.push(saveError(`${label} must be an object.`));
      valid = false;
      continue;
    }
    if (!isInteger(entry.id) || entry.kind !== 'choice') {
      diagnostics.push(saveError(`${label} must have an id and kind "choice".`));
      valid = false;
    }
    if (typeof entry.scene !== 'string' || !isInteger(entry.pc)) {
      diagnostics.push(saveError(`${label} must have a scene and pc.`));
      valid = false;
    } else if (runtimeScenes) {
      const scene = runtimeScenes.get(entry.scene);
      if (!scene || entry.pc >= scene.instructions.length) {
        diagnostics.push(saveError(`${label} points at a missing command.`));
        valid = false;
      }
    }
    if (!validateState(entry.state, diagnostics, label)) {
      valid = false;
    }
    if (!validateStage(entry.stage, diagnostics, label)) {
      valid = false;
    }
    if (entry.selected !== undefined && !isInteger(entry.selected)) {
      diagnostics.push(saveError(`${label}.selected must be an integer.`));
      valid = false;
    }
  }
  return valid;
}

const BACKLOG_KINDS = new Set(['narrate', 'say', 'choice', 'end']);

function validateBacklog(value: unknown, diagnostics: Diagnostic[]): value is BacklogEntry[] {
  if (!Array.isArray(value)) {
    diagnostics.push(saveError('backlog must be an array.'));
    return false;
  }
  let valid = true;
  for (const [index, entry] of value.entries()) {
    const label = `backlog[${index}]`;
    if (!isRecord(entry)) {
      diagnostics.push(saveError(`${label} must be an object.`));
      valid = false;
      continue;
    }
    if (!isInteger(entry.id) || !BACKLOG_KINDS.has(entry.kind as string)) {
      diagnostics.push(saveError(`${label} has an invalid id or kind.`));
      valid = false;
    }
    if (typeof entry.scene !== 'string' || typeof entry.text !== 'string') {
      diagnostics.push(saveError(`${label} must have a scene and text.`));
      valid = false;
    }
    if (entry.speaker !== undefined && typeof entry.speaker !== 'string') {
      diagnostics.push(saveError(`${label}.speaker must be a string.`));
      valid = false;
    }
    if (entry.timelineId !== undefined && !isInteger(entry.timelineId)) {
      diagnostics.push(saveError(`${label}.timelineId must be an integer.`));
      valid = false;
    }
  }
  return valid;
}

export function validateSave(data: unknown, story?: StoryDefinition): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  if (!isRecord(data)) {
    diagnostics.push(saveError('Save data must be an object.'));
    return diagnostics;
  }
  if (data.formatVersion !== 1) {
    diagnostics.push(
      saveError(`Unsupported save format version ${String(data.formatVersion)}; expected 1.`),
    );
    return diagnostics;
  }
  if (typeof data.storyId !== 'string' || data.storyId.length === 0) {
    diagnostics.push(saveError('Save is missing storyId.'));
  }
  if (typeof data.storyVersion !== 'string') {
    diagnostics.push(saveError('Save is missing storyVersion.'));
  }
  if (typeof data.savedAt !== 'string' || Number.isNaN(Date.parse(data.savedAt))) {
    diagnostics.push(saveError('Save is missing a valid savedAt timestamp.'));
  }

  const stateValid = validateState(data.state, diagnostics, 'save');

  const runtime = story ? compileStory(story) : undefined;
  if (story) {
    if (typeof data.storyId === 'string' && data.storyId !== story.id) {
      diagnostics.push(saveError(`Save belongs to story "${data.storyId}", not "${story.id}".`));
    }
    if (typeof data.storyVersion === 'string' && data.storyVersion !== story.version) {
      diagnostics.push(
        saveWarning(
          `Save was created for story version ${data.storyVersion}; current version is ${story.version}.`,
        ),
      );
    }
    if (stateValid && runtime) {
      const scene = runtime.scenes.get((data.state as StoryState).scene);
      if (!scene) {
        diagnostics.push(
          saveError(`Save references missing scene "${(data.state as StoryState).scene}".`),
        );
      } else if ((data.state as StoryState).pc >= scene.instructions.length) {
        diagnostics.push(saveError('Save points past the end of its scene.'));
      }
    }
  }

  validateStage(data.stage, diagnostics, 'save');
  validateTimeline(data.timeline, diagnostics, runtime?.scenes);
  validateBacklog(data.backlog, diagnostics);

  return diagnostics;
}

export function parseSave(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new CrumbRuntimeError(
      `Save is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      RuntimeCodes.corruptSave,
    );
  }
}

export function serializeSave(session: Session): SaveData {
  return session.serialize();
}

export function loadSession(
  story: StoryDefinition,
  save: unknown,
  options: LoadSessionOptions = {},
): Session {
  const data = typeof save === 'string' ? parseSave(save) : save;
  const diagnostics = validateSave(data, story);
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity !== 'error') {
      options.onDiagnostic?.(diagnostic);
    }
  }
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  const first = errors[0];
  if (first) {
    throw new CrumbRuntimeError(`Cannot load save: ${first.message}`, RuntimeCodes.corruptSave, {
      diagnostics,
    });
  }

  const valid = data as SaveData;
  const restore: SessionRestore = {
    state: valid.state,
    stage: valid.stage,
    timeline: valid.timeline,
    backlog: valid.backlog,
  };
  return createSessionFromRestore(story, restore, options);
}

export interface MemorySaveStore extends SaveStore {
  snapshot(): Record<string, SaveData>;
}

export function createMemorySaveStore(initial: Record<string, SaveData> = {}): MemorySaveStore {
  const saves = new Map<string, SaveData>(
    Object.entries(initial).map(([id, data]) => [id, structuredClone(data)]),
  );

  return {
    async list(): Promise<SaveSlotInfo[]> {
      return [...saves.entries()].map(([id, data]) => ({
        id,
        storyId: data.storyId,
        storyVersion: data.storyVersion,
        savedAt: data.savedAt,
        scene: data.state.scene,
      }));
    },
    async read(id: string): Promise<SaveData | null> {
      const data = saves.get(id);
      return data ? structuredClone(data) : null;
    },
    async write(id: string, data: SaveData): Promise<void> {
      saves.set(id, structuredClone(data));
    },
    async delete(id: string): Promise<void> {
      saves.delete(id);
    },
    snapshot(): Record<string, SaveData> {
      return Object.fromEntries(
        [...saves.entries()].map(([id, data]) => [id, structuredClone(data)]),
      );
    },
  };
}
