import { describe, expect, it } from 'vitest';

import { createMemoryProgressStore } from './progress';
import { createSession } from './session';
import { choose, defineStory, end, narrate, say } from './story';
import type { StoryConfig, StoryDefinition } from './types';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'history-story',
    title: 'History Story',
    start: 'start',
    ...config,
  });
}

describe('backlog', () => {
  it('records narration, dialogue, choices, and endings in order', () => {
    const story = makeStory({
      scenes: {
        start: [narrate('A'), say('mara', 'B'), choose([{ text: 'Go', to: 'ending' }])],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    session.advance();
    session.advance();
    session.choose(0);
    expect(session.backlog.map((entry) => entry.kind)).toEqual(['narrate', 'say', 'choice', 'end']);
    expect(session.backlog[1]).toMatchObject({ kind: 'say', speaker: 'mara', text: 'B' });
    expect(session.backlog[2]).toMatchObject({ kind: 'choice', text: 'Go' });
    expect(session.backlog[2]?.timelineId).toBe(session.timeline[0]?.id);
  });

  it('caps the backlog and drops the oldest entries', () => {
    const story = makeStory({
      scenes: { start: [narrate('A'), say('mara', 'B'), narrate('C'), end('done')] },
    });
    const session = createSession(story, { seed: 1, backlogCap: 2 });
    session.start();
    session.advance();
    session.advance();
    session.advance();
    expect(session.backlog.map((entry) => entry.text)).toEqual(['C', 'done']);
  });
});

describe('visited and seen', () => {
  it('counts repeated visits to a scene', () => {
    const story = makeStory({
      scenes: {
        start: [
          choose([
            { text: 'Again', to: 'start' },
            { text: 'End', to: 'ending' },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    session.choose(0);
    expect(session.state.visited.start).toBe(2);
    session.choose(1);
    expect(session.state.visited.ending).toBe(1);
  });

  it('keeps progress when rewinding', () => {
    const progress = createMemoryProgressStore();
    const story = makeStory({
      scenes: {
        start: [narrate('Read me.'), choose([{ text: 'Go', to: 'ending' }])],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1, progress });
    session.start();
    session.advance();
    const timelineId = session.timeline[0]?.id as number;
    session.choose(0);
    expect(progress.isSeen('scene:ending')).toBe(true);
    session.rewindTo(timelineId);
    expect(progress.isSeen('scene:start')).toBe(true);
    expect(progress.isSeen('text:start:0')).toBe(true);
    expect(progress.isSeen('scene:ending')).toBe(true);
  });

  it('marks presentations as seen on replay and keeps progress across sessions', () => {
    const progress = createMemoryProgressStore();
    const story = makeStory({
      scenes: {
        start: [narrate('Read me.'), say('mara', 'Again.'), end('done')],
      },
    });
    const first = createSession(story, { seed: 1, progress });
    first.start();
    expect(first.current).toMatchObject({ kind: 'narrate', seen: false });
    first.advance();
    expect(first.current).toMatchObject({ kind: 'say', seen: false });

    const second = createSession(story, { seed: 1, progress });
    second.start();
    expect(second.current).toMatchObject({ kind: 'narrate', seen: true });
    second.advance();
    expect(second.current).toMatchObject({ kind: 'say', seen: true });
  });

  it('exposes seen() to expressions', () => {
    const story = makeStory({
      scenes: {
        start: [choose([{ text: 'Go', to: 'ending' }])],
        ending: [
          {
            type: 'if',
            condition: {
              type: 'call',
              name: 'seen',
              args: [{ type: 'literal', value: 'start' }],
            },
            consequent: [narrate('Seen.')],
            alternate: [narrate('Unseen.')],
          },
          end('done'),
        ],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    session.choose(0);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Seen.' });
  });
});
