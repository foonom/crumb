import type { JsonValue, StoryDefinition } from '@crumb/core';
import { isJsonValue } from '@crumb/core';

import {
  createHeadlessSession,
  HeadlessAssertionError,
  type HeadlessSession,
  type HeadlessSessionOptions,
} from './headless';

type SetOperator = '=' | '+=' | '-=';

type ParsedCommand =
  | { kind: 'start' }
  | { kind: 'advance' }
  | { kind: 'expect'; expected: string }
  | { kind: 'choose'; option: string | number }
  | { kind: 'set'; name: string; op: SetOperator; value: JsonValue }
  | { kind: 'save'; slot: string }
  | { kind: 'load'; slot: string }
  | { kind: 'rewind'; index: number };

interface ParsedStep {
  index: number;
  line: number;
  command: string;
  parsed: ParsedCommand;
}

export type TranscriptStepStatus = 'passed' | 'failed';

export interface TranscriptStepResult {
  index: number;
  line: number;
  command: string;
  status: TranscriptStepStatus;
}

export interface TranscriptFailure {
  step: number;
  line: number;
  command: string;
  message: string;
  expected?: string;
  actual?: string;
}

export interface TranscriptResult {
  ok: boolean;
  steps: TranscriptStepResult[];
  failure?: TranscriptFailure;
}

export interface TranscriptOptions extends HeadlessSessionOptions {}

class TranscriptParseError extends Error {
  readonly line: number;
  readonly step: number;
  readonly command: string;

  constructor(message: string, line: number, step: number, command: string) {
    super(message);
    this.name = 'TranscriptParseError';
    this.line = line;
    this.step = step;
    this.command = command;
  }
}

function decodeSingleQuoted(text: string): string {
  let result = '';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character !== '\\') {
      result += character;
      continue;
    }
    index += 1;
    const escaped = text[index];
    switch (escaped) {
      case 'n':
        result += '\n';
        break;
      case 'r':
        result += '\r';
        break;
      case 't':
        result += '\t';
        break;
      case '\\':
        result += '\\';
        break;
      case "'":
        result += "'";
        break;
      case '"':
        result += '"';
        break;
      default:
        result += escaped ?? '';
        break;
    }
  }
  return result;
}

function parseQuoted(
  input: string,
  line: number,
  step: number,
  command: string,
  label: string,
): string {
  const text = input.trim();
  if (text.startsWith('"')) {
    const match = /^("(?:\\.|[^"\\])*")\s*$/.exec(text);
    if (!match) {
      throw new TranscriptParseError(`${label} requires a quoted string.`, line, step, command);
    }
    try {
      return JSON.parse(match[1] as string) as string;
    } catch {
      throw new TranscriptParseError(
        `${label} contains an invalid string literal.`,
        line,
        step,
        command,
      );
    }
  }
  if (text.startsWith("'")) {
    const match = /^'((?:\\.|[^'\\])*)'\s*$/.exec(text);
    if (!match) {
      throw new TranscriptParseError(`${label} requires a quoted string.`, line, step, command);
    }
    return decodeSingleQuoted(match[1] as string);
  }
  throw new TranscriptParseError(`${label} requires a quoted string.`, line, step, command);
}

function parseAtom(
  input: string,
  line: number,
  step: number,
  command: string,
  label: string,
): string {
  const text = input.trim();
  if (text.length === 0) {
    throw new TranscriptParseError(`${label} must not be empty.`, line, step, command);
  }
  if (text.startsWith('"') || text.startsWith("'")) {
    return parseQuoted(text, line, step, command, label);
  }
  if (/\s/.test(text)) {
    throw new TranscriptParseError(
      `${label} must be a single token or a quoted string.`,
      line,
      step,
      command,
    );
  }
  return text;
}

function parseValue(input: string, line: number, step: number, command: string): JsonValue {
  const text = input.trim();
  if (text.length === 0) {
    throw new TranscriptParseError('set requires a value.', line, step, command);
  }
  if (text.startsWith('"') || text.startsWith("'")) {
    return parseQuoted(text, line, step, command, 'set value');
  }
  if (text === 'true') {
    return true;
  }
  if (text === 'false') {
    return false;
  }
  if (text === 'null') {
    return null;
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) {
    const value = Number(text);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const value = JSON.parse(text) as unknown;
      if (isJsonValue(value)) {
        return value;
      }
    } catch {
      // Fall through to the parse error below.
    }
    throw new TranscriptParseError('set value must be valid JSON.', line, step, command);
  }
  return text;
}

function parseCommand(raw: string, line: number, step: number): ParsedCommand {
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(raw);
  if (!match) {
    throw new TranscriptParseError('Empty transcript command.', line, step, raw);
  }
  const name = match[1] as string;
  const rest = (match[2] ?? '').trim();

  switch (name) {
    case 'start':
    case 'advance':
      if (rest.length > 0) {
        throw new TranscriptParseError(`${name} does not take arguments.`, line, step, raw);
      }
      return { kind: name };
    case 'expect': {
      const expected = parseQuoted(rest, line, step, raw, 'expect');
      return { kind: 'expect', expected };
    }
    case 'choose': {
      if (/^\d+$/.test(rest)) {
        return { kind: 'choose', option: Number(rest) };
      }
      return {
        kind: 'choose',
        option: parseQuoted(rest, line, step, raw, 'choose'),
      };
    }
    case 'set': {
      const assignment = /^([A-Za-z_][A-Za-z0-9_.-]*)\s*(=|\+=|-=)\s*([\s\S]+)$/.exec(rest);
      if (!assignment) {
        throw new TranscriptParseError(
          'set must look like: set name = value, set name += value, or set name -= value.',
          line,
          step,
          raw,
        );
      }
      return {
        kind: 'set',
        name: assignment[1] as string,
        op: assignment[2] as SetOperator,
        value: parseValue(assignment[3] as string, line, step, raw),
      };
    }
    case 'save':
    case 'load':
      return {
        kind: name,
        slot: parseAtom(rest, line, step, raw, name),
      };
    case 'rewind': {
      if (!/^\d+$/.test(rest)) {
        throw new TranscriptParseError(
          'rewind requires a zero-based timeline index.',
          line,
          step,
          raw,
        );
      }
      return { kind: 'rewind', index: Number(rest) };
    }
    default:
      throw new TranscriptParseError(
        `Unknown transcript command ${JSON.stringify(name)}.`,
        line,
        step,
        raw,
      );
  }
}

function parseTranscript(text: string): ParsedStep[] {
  const steps: ParsedStep[] = [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;
    const commandMatch = /^\s*>\s?(.*)$/.exec(line);
    if (!commandMatch) {
      continue;
    }
    const command = (commandMatch[1] as string).trim();
    if (command.length === 0 || command.startsWith('#')) {
      continue;
    }
    const step = steps.length + 1;
    try {
      steps.push({
        index: step,
        line: lineNumber,
        command,
        parsed: parseCommand(command, lineNumber, step),
      });
    } catch (error) {
      if (error instanceof TranscriptParseError) {
        throw error;
      }
      throw new TranscriptParseError(
        error instanceof Error ? error.message : String(error),
        lineNumber,
        step,
        command,
      );
    }
  }
  return steps;
}

async function execute(play: HeadlessSession, command: ParsedCommand): Promise<void> {
  switch (command.kind) {
    case 'start':
      play.start();
      return;
    case 'advance':
      play.advance();
      return;
    case 'expect':
      play.expect(command.expected);
      return;
    case 'choose':
      play.choose(command.option);
      return;
    case 'set':
      play.set(command.name, command.value, command.op);
      return;
    case 'save':
      await play.save(command.slot);
      return;
    case 'load':
      await play.load(command.slot);
      return;
    case 'rewind':
      play.rewind(command.index);
      return;
  }
}

function failedStep(step: ParsedStep): TranscriptStepResult {
  return {
    index: step.index,
    line: step.line,
    command: step.command,
    status: 'failed',
  };
}

function failureOf(
  step: ParsedStep,
  error: unknown,
  play: HeadlessSession | undefined,
): TranscriptFailure {
  const message = error instanceof Error ? error.message : String(error);
  const expected = error instanceof HeadlessAssertionError ? error.expected : undefined;
  const actual =
    error instanceof HeadlessAssertionError
      ? error.actual
      : play === undefined
        ? undefined
        : play.describeCurrent();
  return {
    step: step.index,
    line: step.line,
    command: step.command,
    message: `Step ${step.index} (line ${step.line}): ${message}`,
    ...(expected === undefined ? {} : { expected }),
    ...(actual === undefined ? {} : { actual }),
  };
}

/**
 * Run a Markdown-ish transcript. Lines starting with `>` are commands; every
 * other line (including headings and comments) is ignored.
 *
 * Commands: `start`, `advance`, `expect "text"`, `choose "label"`, `choose 0`,
 * `set name = value`, `save slot`, `load slot`, and `rewind 0` (timeline index).
 */
export async function runTranscript(
  story: StoryDefinition,
  text: string,
  options: TranscriptOptions = {},
): Promise<TranscriptResult> {
  const play = createHeadlessSession(story, options);
  const steps: TranscriptStepResult[] = [];

  let parsed: ParsedStep[];
  try {
    parsed = parseTranscript(text);
  } catch (error) {
    const parseError = error as TranscriptParseError;
    const step: ParsedStep = {
      index: parseError.step,
      line: parseError.line,
      command: parseError.command,
      parsed: { kind: 'start' },
    };
    steps.push(failedStep(step));
    return {
      ok: false,
      steps,
      failure: failureOf(step, error, play),
    };
  }

  for (const step of parsed) {
    try {
      await execute(play, step.parsed);
      steps.push({
        index: step.index,
        line: step.line,
        command: step.command,
        status: 'passed',
      });
    } catch (error) {
      steps.push(failedStep(step));
      return {
        ok: false,
        steps,
        failure: failureOf(step, error, play),
      };
    }
  }

  return { ok: true, steps };
}

/**
 * Run a headless story test. Use inside a Vitest test:
 *
 * ```ts
 * testStory(story, async (play) => {
 *   play.start();
 *   play.expect('Once upon a time');
 * });
 * ```
 */
export async function testStory(
  story: StoryDefinition,
  fn: (play: HeadlessSession) => void | Promise<void>,
  options: HeadlessSessionOptions = {},
): Promise<HeadlessSession> {
  const play = createHeadlessSession(story, options);
  await fn(play);
  return play;
}
