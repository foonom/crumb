import type {
  JsonValue,
  Presentation,
  SaveStore,
  Session,
  SessionOptions,
  StoryDefinition,
} from '@crumb/core';
import {
  CrumbRuntimeError,
  createMemorySaveStore,
  createSession,
  loadSession,
  presentationText,
  RuntimeCodes,
  writeVariable,
} from '@crumb/core';

const PUMP_LIMIT = 10_000;

export interface HeadlessSessionOptions extends SessionOptions {
  /** Store used by transcript `save`/`load` steps. Defaults to an in-memory store. */
  saveStore?: SaveStore;
  /** Auto-advance custom components like text. Defaults to true. */
  autoCompleteComponents?: boolean;
}

export class HeadlessAssertionError extends Error {
  readonly expected: string;
  readonly actual: string;

  constructor(message: string, expected: string, actual: string) {
    super(message);
    this.name = 'HeadlessAssertionError';
    this.expected = expected;
    this.actual = actual;
  }
}

/** Compact, human-readable description used in transcript failures. */
export function describePresentation(presentation: Presentation | null): string {
  if (presentation === null) {
    return 'nothing';
  }
  switch (presentation.kind) {
    case 'narrate':
      return `narrate: ${JSON.stringify(presentation.text)}`;
    case 'say':
      return `say ${presentation.speaker}: ${JSON.stringify(presentation.text)}`;
    case 'choice':
      return `choice: ${presentation.options
        .map((option) => `${JSON.stringify(option.text)}${option.disabled ? ' (disabled)' : ''}`)
        .join(' / ')}`;
    case 'component':
      return `component: ${presentation.name}`;
    case 'end':
      return `end: ${presentation.endingId}`;
  }
}

export function presentationMatches(presentation: Presentation, expected: string): boolean {
  return presentationText(presentation).includes(expected);
}

type SetOperator = '=' | '+=' | '-=';

/**
 * A DOM-free renderer used by transcript tests. It records every presentation
 * and advances through narration, dialogue, and (by default) components until
 * it reaches a choice or ending.
 */
export interface HeadlessSession {
  readonly session: Session;
  readonly current: Presentation | null;
  readonly presentations: readonly Presentation[];
  readonly saveStore: SaveStore;
  /** Zero-based index of the next presentation an `expect` will inspect. */
  readonly expectationCursor: number;
  start(): void;
  advance(): void;
  /** Match the expected substring against the next recorded presentation. */
  expect(expected: string): Presentation;
  choose(option: string | number): void;
  set(name: string, value: JsonValue, op?: SetOperator): void;
  save(slot: string): Promise<void>;
  load(slot: string): Promise<void>;
  /** Rewind to a zero-based timeline index. */
  rewind(index: number): void;
  describeCurrent(): string;
}

function sessionOptionsOf(options: HeadlessSessionOptions): SessionOptions {
  const result: SessionOptions = {};
  if (options.seed !== undefined) {
    result.seed = options.seed;
  }
  if (options.rewind !== undefined) {
    result.rewind = options.rewind;
  }
  if (options.timelineCap !== undefined) {
    result.timelineCap = options.timelineCap;
  }
  if (options.backlogCap !== undefined) {
    result.backlogCap = options.backlogCap;
  }
  if (options.progress !== undefined) {
    result.progress = options.progress;
  }
  if (options.onRewind !== undefined) {
    result.onRewind = options.onRewind;
  }
  return result;
}

export function createHeadlessSession(
  story: StoryDefinition,
  options: HeadlessSessionOptions = {},
): HeadlessSession {
  const sessionOptions = sessionOptionsOf(options);
  const saveStore = options.saveStore ?? createMemorySaveStore();
  const autoCompleteComponents = options.autoCompleteComponents ?? true;
  const presentations: Presentation[] = [];
  let session = createSession(story, {
    ...sessionOptions,
    seed: options.seed ?? 1,
  });
  let expectationCursor = 0;
  let started = false;

  function capture(): void {
    if (session.current !== null) {
      presentations.push(structuredClone(session.current));
    }
  }

  function pump(): void {
    let steps = 0;
    while (session.current !== null) {
      const kind = session.current.kind;
      if (
        kind !== 'narrate' &&
        kind !== 'say' &&
        !(kind === 'component' && autoCompleteComponents)
      ) {
        return;
      }
      steps += 1;
      if (steps > PUMP_LIMIT) {
        throw new CrumbRuntimeError(
          `Headless session exceeded ${PUMP_LIMIT} automatic advances.`,
          RuntimeCodes.invalidOperation,
        );
      }
      session.advance();
      capture();
    }
  }

  function requireStarted(): void {
    if (!started) {
      start();
    }
  }

  function start(): void {
    if (started) {
      return;
    }
    started = true;
    expectationCursor = presentations.length;
    session.start();
    capture();
    pump();
  }

  function advance(): void {
    requireStarted();
    if (session.current === null) {
      throw new CrumbRuntimeError('No presentation to advance.', RuntimeCodes.invalidOperation);
    }
    if (session.current.kind === 'choice') {
      throw new CrumbRuntimeError(
        'A choice must be resolved with choose().',
        RuntimeCodes.invalidChoice,
      );
    }
    if (session.current.kind === 'end') {
      return;
    }
    session.advance();
    capture();
    pump();
  }

  function expect(expected: string): Presentation {
    requireStarted();
    const presentation = presentations[expectationCursor];
    if (presentation === undefined) {
      throw new HeadlessAssertionError(
        `Expected ${JSON.stringify(expected)}, but there are no more recorded presentations.`,
        expected,
        describePresentation(session.current),
      );
    }
    if (!presentationMatches(presentation, expected)) {
      throw new HeadlessAssertionError(
        `Expected ${JSON.stringify(expected)}, but the next presentation was ${describePresentation(presentation)}.`,
        expected,
        describePresentation(presentation),
      );
    }
    expectationCursor += 1;
    return presentation;
  }

  function choose(option: string | number): void {
    requireStarted();
    const current = session.current;
    if (current === null || current.kind !== 'choice') {
      throw new CrumbRuntimeError('No choice is currently presented.', RuntimeCodes.invalidChoice, {
        option,
        current: describePresentation(current),
      });
    }

    let index: number;
    if (typeof option === 'number') {
      index = option;
    } else {
      index = current.options.findIndex((candidate) => candidate.text === option);
      if (index < 0) {
        throw new HeadlessAssertionError(
          `Choice ${JSON.stringify(option)} was not presented.`,
          option,
          describePresentation(current),
        );
      }
    }

    const before = presentations.length;
    session.choose(index);
    expectationCursor = before;
    capture();
    pump();
  }

  function set(name: string, value: JsonValue, op: SetOperator = '='): void {
    writeVariable(session.state.vars, name, value, op);
  }

  async function save(slot: string): Promise<void> {
    if (slot.trim().length === 0) {
      throw new CrumbRuntimeError('Save slot must not be empty.', RuntimeCodes.invalidOperation);
    }
    await saveStore.write(slot, session.serialize());
  }

  async function load(slot: string): Promise<void> {
    const data = await saveStore.read(slot);
    if (data === null) {
      throw new CrumbRuntimeError(
        `Save slot ${JSON.stringify(slot)} does not exist.`,
        RuntimeCodes.corruptSave,
        { slot },
      );
    }
    const before = presentations.length;
    session = loadSession(story, data, sessionOptions);
    started = true;
    expectationCursor = before;
    capture();
    pump();
  }

  function rewind(index: number): void {
    requireStarted();
    const entry = session.timeline[index];
    if (entry === undefined) {
      throw new CrumbRuntimeError(
        `Timeline index ${index} is not available (0-${session.timeline.length - 1}).`,
        RuntimeCodes.invalidOperation,
        { index, timelineLength: session.timeline.length },
      );
    }
    const before = presentations.length;
    session.rewindTo(entry.id);
    expectationCursor = before;
    capture();
    pump();
  }

  return {
    get session() {
      return session;
    },
    get current() {
      return session.current;
    },
    get presentations() {
      return presentations;
    },
    get saveStore() {
      return saveStore;
    },
    get expectationCursor() {
      return expectationCursor;
    },
    start,
    advance,
    expect,
    choose,
    set,
    save,
    load,
    rewind,
    describeCurrent() {
      return describePresentation(session.current);
    },
  };
}
