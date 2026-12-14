import {
  createRng,
  type ExpressionNode,
  evaluateCondition as evaluateCoreCondition,
  evaluateExpression as evaluateCoreExpression,
  type JsonObject,
  type JsonValue,
  type Rng,
  type RngState,
  type StoryContext,
} from '@crumb/core';

export type EvaluationRng = Rng | RngState | number;

/**
 * Minimal state needed to evaluate an expression.
 *
 * The session supplies a full `StoryContext`; compiler and test callers can
 * pass plain data plus an optional seeded RNG instead.
 */
export interface EvaluationState {
  vars: JsonObject;
  visited?: Record<string, number>;
  seen?: (scene: string) => boolean;
  random?: () => number;
  chance?: (probability: number) => boolean;
  rng?: EvaluationRng;
}

export type EvaluationInput = EvaluationState | StoryContext;

function toRng(source: EvaluationRng | undefined): Rng {
  if (source === undefined) {
    return createRng();
  }
  if (typeof source === 'number') {
    return createRng(source);
  }
  if ('random' in source) {
    return source;
  }
  return createRng(source.seed, source.counter);
}

function isStoryContext(state: EvaluationInput): state is StoryContext {
  return (
    typeof state.random === 'function' &&
    typeof state.chance === 'function' &&
    typeof state.seen === 'function'
  );
}

function contextFrom(state: EvaluationInput): StoryContext {
  if (isStoryContext(state)) {
    return state;
  }

  const rng = toRng(state.rng);
  const random = state.random ?? (() => rng.random());
  const chance = state.chance ?? ((probability: number) => rng.chance(probability));

  return {
    vars: state.vars,
    visited: state.visited ?? {},
    random,
    chance,
    seen: state.seen ?? (() => false),
  };
}

/** Evaluate a parsed expression using the same semantics as the runtime. */
export function evaluateExpression(node: ExpressionNode, state: EvaluationInput): JsonValue {
  return evaluateCoreExpression(node, contextFrom(state));
}

/** Evaluate an expression node as a boolean condition. */
export function evaluateCondition(node: ExpressionNode, state: EvaluationInput): boolean {
  return evaluateCoreCondition(node, contextFrom(state));
}
