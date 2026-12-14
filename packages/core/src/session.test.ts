import { describe, expect, it } from 'vitest';

import { createSession, createSessionFromRestore } from './session';
import {
  bg,
  choose,
  custom,
  defineStory,
  end,
  goto,
  hide,
  ifThen,
  music,
  narrate,
  run,
  say,
  set,
  sfx,
  show,
  stopMusic,
  wait,
} from './story';
import type { SessionOptions, StoryConfig, StoryDefinition } from './types';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'test-story',
    title: 'Test Story',
    start: 'start',
    ...config,
  });
}

function text(story: StoryDefinition, options?: SessionOptions): string[] {
  const session = createSession(story, { seed: 1, ...options });
  const lines: string[] = [];
  session.start();
  let guard = 0;
  while (session.current && guard < 30) {
    guard += 1;
    if (session.current.kind === 'narrate' || session.current.kind === 'say') {
      lines.push(session.current.text);
      session.advance();
    } else {
      break;
    }
  }
  return lines;
}

describe('session presentation loop', () => {
  it('plays narration to dialogue to end', () => {
    const story = makeStory({
      scenes: {
        start: [narrate('The light is out.'), say('mara', 'You came.'), end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'The light is out.' });
    session.advance();
    expect(session.current).toMatchObject({
      kind: 'say',
      speaker: 'mara',
      text: 'You came.',
    });
    session.advance();
    expect(session.current).toMatchObject({ kind: 'end', endingId: 'done' });
    session.advance();
    expect(session.current).toMatchObject({ kind: 'end', endingId: 'done' });
  });

  it('applies instant stage commands without blocking', () => {
    const story = makeStory({
      scenes: {
        start: [
          bg('stairs'),
          music('wind'),
          show('mara', 'neutral', 'left'),
          wait(100),
          narrate('Start.'),
          custom('inventory'),
          hide('mara'),
          stopMusic(),
          end('done'),
        ],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.current).toMatchObject({ kind: 'narrate' });
    expect(session.stage).toMatchObject({
      background: 'stairs',
      music: { asset: 'wind', loop: true },
      sprites: { mara: { expression: 'neutral', position: 'left' } },
    });
    session.advance();
    expect(session.current).toMatchObject({ kind: 'component', name: 'inventory' });
    expect(session.stage.music).not.toBeNull();
    session.advance();
    expect(session.current).toMatchObject({ kind: 'end' });
    expect(session.stage.background).toBe('stairs');
    expect(session.stage.music).toBeNull();
    expect(session.stage.sprites).toEqual({});
  });

  it('follows goto and increments visited counts', () => {
    const story = makeStory({
      scenes: {
        start: [narrate('Here.'), goto('next')],
        next: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.state.visited).toEqual({ start: 1 });
    session.advance();
    expect(session.state.scene).toBe('next');
    expect(session.state.visited).toEqual({ start: 1, next: 1 });
    expect(session.current).toMatchObject({ kind: 'end' });
  });

  it('lowers conditional branches and skips the untaken branch', () => {
    const condition = {
      type: 'binary' as const,
      operator: '>=' as const,
      left: { type: 'variable' as const, name: 'trust' },
      right: { type: 'literal' as const, value: 2 },
    };
    const story = makeStory({
      vars: { trust: 0 },
      scenes: {
        start: [ifThen(condition, [narrate('Trusted.')], [narrate('Not yet.')]), end('done')],
      },
    });
    const low = createSession(story, { seed: 1 });
    low.start();
    expect(low.current).toMatchObject({ kind: 'narrate', text: 'Not yet.' });

    const high = createSession(story, { seed: 1 });
    high.state.vars.trust = 2;
    high.start();
    expect(high.current).toMatchObject({ kind: 'narrate', text: 'Trusted.' });
  });

  it('runs handlers with set, goto, end, and component actions', () => {
    const story = makeStory({
      vars: { trust: 0 },
      handlers: {
        bump(ctx) {
          ctx.set('trust', 1, '+=');
        },
        jump(ctx) {
          ctx.goto('second');
        },
        finish(ctx) {
          ctx.end('handler-end');
        },
        open(ctx) {
          ctx.showComponent('panel', { title: 'Bag' });
        },
      },
      components: {
        panel: {
          render() {
            return { element: document.createElement('div'), destroy: () => undefined };
          },
        },
      },
      scenes: {
        start: [run('bump'), run('jump')],
        second: [run('open'), run('finish')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.state.vars.trust).toBe(1);
    expect(session.current).toMatchObject({
      kind: 'component',
      name: 'panel',
      props: { title: 'Bag' },
    });
    session.advance();
    expect(session.current).toMatchObject({ kind: 'end', endingId: 'handler-end' });
  });

  it('notifies subscribers with cloned snapshots', () => {
    const story = makeStory({ scenes: { start: [narrate('Hello.'), end('done')] } });
    const session = createSession(story, { seed: 1 });
    const seen: string[] = [];
    const unsubscribe = session.subscribe((snapshot) => {
      seen.push(snapshot.current?.kind ?? 'none');
      snapshot.state.vars.injected = true;
    });
    session.start();
    expect(seen).toEqual(['narrate']);
    expect(session.state.vars.injected).toBeUndefined();
    unsubscribe();
    session.advance();
    expect(seen).toEqual(['narrate']);
  });

  it('rejects advancing through a choice', () => {
    const story = makeStory({
      scenes: { start: [choose([{ text: 'Go', to: 'ending' }])], ending: [end('done')] },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(() => session.advance()).toThrowError(expect.objectContaining({ code: 'CRB101' }));
  });

  it('rejects goto targets that do not exist', () => {
    const story = makeStory({ scenes: { start: [goto('missing')] } });
    const session = createSession(story, { seed: 1 });
    expect(() => session.start()).toThrowError(expect.objectContaining({ code: 'CRB001' }));
  });

  it('does not share variable objects with the story definition', () => {
    const story = makeStory({
      vars: { inventory: ['key'] },
      scenes: { start: [set('inventory', ['map']), end('done')] },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.state.vars.inventory).toEqual(['map']);
    expect(story.vars.inventory).toEqual(['key']);
  });

  it('collects text through the helper', () => {
    const story = makeStory({
      scenes: { start: [narrate('A'), say('mara', 'B'), end('done')] },
    });
    expect(text(story)).toEqual(['A', 'B']);
  });

  it('exposes a session-backed context for custom components', () => {
    const story = makeStory({
      vars: { gold: 2 },
      scenes: { start: [end('done')] },
    });
    const session = createSession(story, { seed: 7 });

    expect(session.context.vars).toBe(session.state.vars);
    session.context.vars.gold = 4;
    expect(session.state.vars.gold).toBe(4);

    const value = session.context.random();
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
    expect(session.state.rng.counter).toBe(1);

    session.start();
    expect(session.context.seen('start')).toBe(true);
  });
});

describe('session events', () => {
  it('delivers sfx events once, alongside the next presentation', () => {
    const story = makeStory({
      scenes: { start: [sfx('creak'), narrate('The door opens.'), end('done')] },
    });
    const session = createSession(story, { seed: 1 });
    const snapshots: { events: readonly { type: string; asset: string }[]; text?: string }[] = [];
    session.subscribe((snapshot) => {
      snapshots.push({
        events: snapshot.events,
        ...(snapshot.current?.kind === 'narrate' ? { text: snapshot.current.text } : {}),
      });
    });
    session.start();

    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.events).toEqual([{ type: 'sfx', asset: 'creak' }]);
    expect(snapshots[0]?.text).toBe('The door opens.');

    session.advance();
    expect(snapshots[1]?.events).toEqual([]);
  });

  it('does not replay sfx while restoring a save', () => {
    const story = makeStory({
      scenes: { start: [sfx('creak'), narrate('The door opens.'), end('done')] },
    });
    const original = createSession(story, { seed: 1 });
    original.start();
    const save = original.serialize();
    const events: string[] = [];
    const restored = createSessionFromRestore(story, save, { seed: 1 });
    restored.subscribe((snapshot) => {
      events.push(...snapshot.events.map((event) => event.asset));
    });
    expect('events' in save).toBe(false);
    expect(restored.current).toMatchObject({ kind: 'narrate', text: 'The door opens.' });
    restored.advance();
    expect(events).toEqual([]);
  });
});
