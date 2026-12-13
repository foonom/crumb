import { describe, expect, it, vi } from 'vitest';

import { loadSession, serializeSave } from './save';
import { createSession } from './session';
import { bg, choose, defineStory, end, narrate, set } from './story';
import type { StoryConfig, StoryDefinition } from './types';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'rewind-story',
    title: 'Rewind Story',
    start: 'start',
    ...config,
  });
}

function branchingStory(): StoryDefinition {
  return makeStory({
    vars: { trust: 1 },
    scenes: {
      start: [
        bg('harbor'),
        narrate('Start.'),
        choose([
          { text: 'Left', to: 'left' },
          { text: 'Right', to: 'right' },
        ]),
      ],
      left: [
        set('trust', 5, '+='),
        bg('left'),
        narrate('Left.'),
        choose([{ text: 'Finish', to: 'ending' }]),
      ],
      right: [narrate('Right.'), choose([{ text: 'Finish', to: 'ending' }])],
      ending: [end('done')],
    },
  });
}

function atFirstChoice(story: StoryDefinition) {
  const session = createSession(story, { seed: 1 });
  session.start();
  session.advance();
  const entry = session.timeline[0];
  if (!entry) {
    throw new Error('Expected a timeline entry.');
  }
  return { session, entry };
}

describe('choice rewind', () => {
  it('restores vars, scene, stage, and presentation, then drops the future', () => {
    const story = branchingStory();
    const { session, entry } = atFirstChoice(story);
    session.choose(0);
    expect(session.state.scene).toBe('left');
    expect(session.state.vars.trust).toBe(6);
    expect(session.stage.background).toBe('left');
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Left.' });

    session.rewindTo(entry.id);
    expect(session.current).toMatchObject({ kind: 'choice' });
    expect(session.state.scene).toBe('start');
    expect(session.state.vars.trust).toBe(1);
    expect(session.stage.background).toBe('harbor');
    expect(session.timeline).toHaveLength(1);
    expect(session.timeline[0]?.selected).toBeUndefined();
    expect(session.backlog.map((item) => item.text)).toEqual(['Start.', 'Left / Right']);
  });

  it('records the chosen index in the timeline entry', () => {
    const story = branchingStory();
    const { session, entry } = atFirstChoice(story);
    session.choose(1);
    expect(session.timeline[0]).toMatchObject({ id: entry.id, selected: 1 });
  });

  it('calls the rewind hook with the restored snapshot', () => {
    const story = branchingStory();
    const { session, entry } = atFirstChoice(story);
    const onRewind = vi.fn();
    const observed = createSession(story, { seed: 1, onRewind });
    observed.start();
    observed.advance();
    observed.choose(0);
    observed.rewindTo(entry.id);
    expect(onRewind).toHaveBeenCalledWith(
      expect.objectContaining({
        current: expect.objectContaining({ kind: 'choice' }),
        state: expect.objectContaining({ scene: 'start' }),
      }),
    );
    session.rewindTo(entry.id);
  });

  it('disables snapshots and rewind UI state with rewind: off', () => {
    const story = makeStory({
      player: { rewind: 'off' },
      scenes: {
        start: [choose([{ text: 'Go', to: 'ending' }])],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.timeline).toEqual([]);
    expect(() => session.rewindTo(1)).toThrowError(expect.objectContaining({ code: 'CRB100' }));
    const save = serializeSave(session);
    expect(save.timeline).toEqual([]);
  });

  it('caps the timeline and rejects dropped entries', () => {
    const story = makeStory({
      scenes: {
        start: [
          choose([
            { text: 'A', to: 'a' },
            { text: 'B', to: 'b' },
          ]),
        ],
        a: [
          choose([
            { text: 'B', to: 'b' },
            { text: 'End', to: 'ending' },
          ]),
        ],
        b: [
          choose([
            { text: 'A', to: 'a' },
            { text: 'End', to: 'ending' },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1, timelineCap: 2 });
    session.start();
    const first = session.timeline[0]?.id as number;
    session.choose(0);
    const second = session.timeline[1]?.id as number;
    session.choose(0);
    const third = session.timeline[1]?.id as number;
    expect(session.timeline.map((entry) => entry.id)).toEqual([second, third]);
    expect(() => session.rewindTo(first)).toThrowError(expect.objectContaining({ code: 'CRB100' }));
    session.rewindTo(second);
    expect(session.current).toMatchObject({ kind: 'choice' });
  });

  it('survives the rewind -> branch -> save -> load -> rewind matrix', () => {
    const story = branchingStory();
    const session = createSession(story, { seed: 1 });
    session.start();
    session.advance();
    const first = session.timeline[0]?.id as number;
    session.choose(0);
    session.advance();
    expect(session.state.scene).toBe('left');

    const raw = JSON.stringify(serializeSave(session));
    const loaded = loadSession(story, raw, { seed: 2 });
    expect(loaded.current).toMatchObject({ kind: 'choice' });

    loaded.rewindTo(first);
    expect(loaded.current).toMatchObject({ kind: 'choice' });
    expect(loaded.state.scene).toBe('start');
    expect(loaded.state.vars.trust).toBe(1);

    loaded.choose(1);
    expect(loaded.current).toMatchObject({ kind: 'narrate', text: 'Right.' });
    expect(loaded.state.scene).toBe('right');
    loaded.advance();
    expect(loaded.current).toMatchObject({ kind: 'choice' });

    const secondSave = JSON.stringify(serializeSave(loaded));
    const reloaded = loadSession(story, secondSave);
    expect(reloaded.timeline.map((entry) => entry.id)).toEqual([first, reloaded.timeline[1]?.id]);
    expect(reloaded.timeline[0]).toMatchObject({ selected: 1 });
    reloaded.rewindTo(first);
    reloaded.choose(0);
    expect(reloaded.current).toMatchObject({ kind: 'narrate', text: 'Left.' });
    expect(reloaded.backlog.map((item) => item.text)).toEqual(['Start.', 'Left / Right', 'Left.']);
    expect(reloaded.backlog.some((item) => item.text === 'Right.')).toBe(false);
  });

  it('keeps a rewind target after saving and loading at that choice', () => {
    const story = branchingStory();
    const { session, entry } = atFirstChoice(story);
    const raw = JSON.stringify(serializeSave(session));
    const loaded = loadSession(story, raw);
    expect(loaded.timeline).toHaveLength(1);
    loaded.rewindTo(entry.id);
    expect(loaded.current).toMatchObject({ kind: 'choice' });
    expect(loaded.timeline).toHaveLength(1);
    expect(loaded.backlog.map((item) => item.text)).toEqual(['Start.', 'Left / Right']);
  });
});
