import {
  choose,
  createMemoryProgressStore,
  createSession,
  defineStory,
  end,
  narrate,
  type SessionSnapshot,
} from '@crumb/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AdvanceMode, createAutoAdvance } from './auto';

function makeStory() {
  return defineStory({
    id: 'auto-story',
    title: 'Auto Story',
    start: 'start',
    scenes: {
      start: [narrate('First.'), narrate('Second.'), choose([{ text: 'Go', to: 'ending' }])],
      ending: [end('done')],
    },
  });
}

function setup(options: { delayMs?: number; skipStop?: () => void } = {}) {
  const story = makeStory();
  const session = createSession(story, { seed: 1 });
  let snapshot: SessionSnapshot | null = null;
  session.subscribe((next) => {
    snapshot = next;
  });
  session.start();
  const completeReveal = vi.fn();
  const controller = createAutoAdvance({
    advance: () => {
      session.advance();
    },
    getDelayMs: () => options.delayMs ?? 1000,
    completeReveal,
    ...(options.skipStop === undefined ? {} : { onSkipStop: options.skipStop }),
  });
  return {
    session,
    controller,
    completeReveal,
    snapshot(): SessionSnapshot {
      return snapshot as SessionSnapshot;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('auto advance', () => {
  it('waits for the reveal and then advances after the delay', () => {
    vi.useFakeTimers();
    const { session, controller, snapshot } = setup({ delayMs: 500 });
    controller.setMode('auto');
    controller.render(snapshot());
    controller.revealComplete();

    vi.advanceTimersByTime(499);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'First.' });
    vi.advanceTimersByTime(1);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Second.' });
  });

  it('does not advance before the reveal completes', () => {
    vi.useFakeTimers();
    const { session, controller, snapshot } = setup();
    controller.setMode('auto');
    controller.render(snapshot());
    vi.advanceTimersByTime(5000);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'First.' });
  });

  it('stops at choices and endings', () => {
    vi.useFakeTimers();
    const { controller, snapshot, session } = setup({ delayMs: 10 });
    controller.setMode('auto');
    controller.render(snapshot());
    controller.revealComplete();

    vi.advanceTimersByTime(10);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Second.' });
    controller.render(snapshot());
    controller.revealComplete();
    vi.advanceTimersByTime(10);
    expect(session.current).toMatchObject({ kind: 'choice' });

    controller.render(snapshot());
    controller.revealComplete();
    vi.advanceTimersByTime(100);
    expect(session.current).toMatchObject({ kind: 'choice' });
  });

  it('skips text that was read before', () => {
    vi.useFakeTimers();
    const story = makeStory();
    const progress = createMemoryProgressStore(['text:start:0', 'text:start:1']);
    const session = createSession(story, { seed: 1, progress });
    let snapshot: SessionSnapshot | null = null;
    session.subscribe((next) => {
      snapshot = next;
    });
    session.start();

    const completeReveal = vi.fn();
    const controller = createAutoAdvance({
      advance: () => session.advance(),
      completeReveal,
    });
    controller.setMode('skip');
    controller.render(snapshot as unknown as SessionSnapshot);
    expect(completeReveal).toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Second.' });
  });

  it('stops skip mode when it reaches unread text', () => {
    const onSkipStop = vi.fn();
    const { controller, snapshot, session } = setup({ skipStop: onSkipStop });
    controller.setMode('skip');
    controller.render(snapshot());
    expect(controller.mode).toBe('off');
    expect(onSkipStop).toHaveBeenCalledTimes(1);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'First.' });
  });

  it('cancels pending advances when the mode is turned off', () => {
    vi.useFakeTimers();
    const { controller, snapshot, session } = setup({ delayMs: 100 });
    controller.setMode('auto');
    controller.render(snapshot());
    controller.revealComplete();
    controller.setMode('off');
    vi.advanceTimersByTime(500);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'First.' });
  });

  it('cancels pending advances on destroy', () => {
    vi.useFakeTimers();
    const { controller, snapshot, session } = setup({ delayMs: 100 });
    controller.setMode('auto');
    controller.render(snapshot());
    controller.revealComplete();
    controller.destroy();
    vi.advanceTimersByTime(500);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'First.' });
  });

  it('reports the current mode', () => {
    const { controller } = setup();
    const modes: AdvanceMode[] = [];
    controller.setMode('auto');
    modes.push(controller.mode);
    controller.setMode('skip');
    modes.push(controller.mode);
    controller.setMode('off');
    modes.push(controller.mode);
    expect(modes).toEqual(['auto', 'skip', 'off']);
  });
});
