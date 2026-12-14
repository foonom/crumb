import { readFileSync } from 'node:fs';

import type {
  ChoiceOption,
  Command,
  Condition,
  ExpressionNode,
  JsonObject,
  StoryContext,
  StoryDefinition,
} from '@crumb/core';
import { describe, expect, it } from 'vitest';

import jsStory from '../../../examples/lighthouse-js/story/main';
import { evaluateCondition, evaluateExpression } from './expressions/evaluate';
import { compileMarkdown } from './markdown/scenes';

const FILE = 'examples/lighthouse-md/story/main.crumb.md';
const source = readFileSync(
  new URL('../../../examples/lighthouse-md/story/main.crumb.md', import.meta.url),
  'utf8',
);
const mdStory = compileMarkdown(source, { file: FILE }).story;

const TRUST = [0, 1, 2, 3];
const STATES: JsonObject[] = TRUST.flatMap((trust) =>
  [false, true].flatMap((hasKey) =>
    [false, true].map((lanternLit) => ({ trust, hasKey, lanternLit })),
  ),
);

function contextFor(vars: JsonObject): StoryContext {
  return {
    vars,
    visited: {},
    random: () => 0.5,
    chance: () => false,
    seen: () => false,
  };
}

function normalizeCondition(condition: Condition): boolean[] {
  return STATES.map((vars) => {
    if (typeof condition === 'boolean') {
      return condition;
    }
    if (typeof condition === 'function') {
      return condition(contextFor(vars));
    }
    return evaluateCondition(condition, { vars });
  });
}

function isExpressionNode(value: unknown): value is ExpressionNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'type' in value &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

function normalizeValue(value: unknown): unknown {
  if (isExpressionNode(value)) {
    return STATES.map((vars) => evaluateExpression(value, { vars }));
  }
  return value;
}

function normalizeOption(option: ChoiceOption): unknown {
  return {
    text: option.text,
    to: option.to,
    ...(option.when === undefined ? {} : { when: normalizeCondition(option.when) }),
    ...(option.do === undefined ? {} : { do: option.do.map(normalizeCommand) }),
  };
}

function normalizeCommand(command: Command): unknown {
  const normalized: Record<string, unknown> = { type: command.type };

  for (const [key, value] of Object.entries(command)) {
    if (key === 'type' || key === 'source') {
      continue;
    }
    if (key === 'condition' || key === 'when') {
      normalized[key] = normalizeCondition(value as Condition);
      continue;
    }
    if (key === 'consequent' || key === 'alternate' || key === 'do') {
      normalized[key] = (value as Command[]).map(normalizeCommand);
      continue;
    }
    if (key === 'options') {
      normalized[key] = (value as ChoiceOption[]).map(normalizeOption);
      continue;
    }
    normalized[key] = normalizeValue(value);
  }

  return normalized;
}

function normalizeStory(story: StoryDefinition): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(story.scenes).map(([id, commands]) => [id, commands.map(normalizeCommand)]),
  );
}

function sharedConfig(story: StoryDefinition) {
  return {
    title: story.title,
    start: story.start,
    version: story.version,
    vars: story.vars,
    characters: story.characters,
    player: story.player,
    build: story.build,
  };
}

describe('lighthouse JS and Markdown equivalence', () => {
  it('keeps the same story config apart from the entry ID and extensions', () => {
    expect(sharedConfig(mdStory)).toEqual(sharedConfig(jsStory));
  });

  it('produces the same scene graph and command list', () => {
    expect(Object.keys(mdStory.scenes)).toEqual(Object.keys(jsStory.scenes));
    expect(normalizeStory(mdStory)).toEqual(normalizeStory(jsStory));
  });
});
