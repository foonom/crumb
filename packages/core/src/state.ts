import { CrumbRuntimeError, RuntimeCodes } from './errors';
import type { JsonObject, JsonValue, StageState, StoryDefinition, StoryState } from './types';

export type JsonType = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';

export function cloneJsonValue<T extends JsonValue>(value: T): T {
  return structuredClone(value);
}

export function cloneJsonObject(value: JsonObject): JsonObject {
  return structuredClone(value);
}

export function createStageState(): StageState {
  return { background: null, music: null, sprites: {} };
}

export function cloneStageState(stage: StageState): StageState {
  return structuredClone(stage);
}

export function createStoryState(story: StoryDefinition, seed: number, counter = 0): StoryState {
  return {
    scene: story.start,
    pc: 0,
    vars: cloneJsonObject(story.vars),
    visited: {},
    rng: { seed: seed >>> 0, counter },
  };
}

export function cloneStoryState(state: StoryState): StoryState {
  return structuredClone(state);
}

export function jsonTypeOf(value: JsonValue): JsonType {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value as JsonType;
}

export function jsonEqual(left: JsonValue, right: JsonValue): boolean {
  if (left === right) {
    return true;
  }
  const leftType = jsonTypeOf(left);
  if (leftType !== jsonTypeOf(right)) {
    return false;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => jsonEqual(item, right[index] as JsonValue))
    );
  }
  if (leftType === 'object') {
    const leftObject = left as JsonObject;
    const rightObject = right as JsonObject;
    return (
      Object.keys(leftObject).length === Object.keys(rightObject).length &&
      Object.keys(leftObject).every(
        (key) =>
          Object.hasOwn(rightObject, key) &&
          jsonEqual(leftObject[key] as JsonValue, rightObject[key] as JsonValue),
      )
    );
  }
  return false;
}

export function readVariable(vars: JsonObject, name: string): JsonValue {
  if (!Object.hasOwn(vars, name)) {
    throw new CrumbRuntimeError(`Undefined variable "${name}".`, RuntimeCodes.undefinedVariable, {
      variable: name,
    });
  }
  return vars[name] as JsonValue;
}

/** Assign, increment, or decrement a JSON variable in place. */
export function writeVariable(
  vars: JsonObject,
  name: string,
  value: JsonValue,
  op: '=' | '+=' | '-=' = '=',
): void {
  if (op === '=') {
    vars[name] = cloneJsonValue(value);
    return;
  }

  const current = readVariable(vars, name);

  if (typeof current === 'number' && typeof value === 'number') {
    const next = op === '+=' ? current + value : current - value;
    if (!Number.isFinite(next)) {
      throw new CrumbRuntimeError(
        `Variable "${name}" produced a non-finite number.`,
        RuntimeCodes.typeError,
        { variable: name, op, value },
      );
    }
    vars[name] = next;
    return;
  }

  if (op === '+=' && typeof current === 'string' && typeof value === 'string') {
    vars[name] = current + value;
    return;
  }

  throw new CrumbRuntimeError(
    `Cannot apply "${op}" to ${jsonTypeOf(current)} variable "${name}" and ${jsonTypeOf(value)} value.`,
    RuntimeCodes.typeError,
    { variable: name, op, current: jsonTypeOf(current), value: jsonTypeOf(value) },
  );
}
