import type { StoryDefinition } from '@crumb/core';
import { choose, custom, defineStory, end, narrate, say, set } from '@crumb/core';
import { describe, expect, it } from 'vitest';
import { createHeadlessSession } from './headless';
import { runTranscript, testStory } from './transcript';

function lighthouse(): StoryDefinition {
  return defineStory({
    id: 'lighthouse',
    title: 'Lighthouse',
    start: 'start',
    vars: { trust: 0 },
    components: {
      inventory: {
        render() {
          return { element: document.createElement('div'), destroy: () => undefined };
        },
      },
    },
    scenes: {
      start: [
        narrate('The light has been out for three days.'),
        say('mara', 'You came.'),
        choose([
          { text: 'Climb the stairs', to: 'stairs' },
          { text: 'Ask about the light', to: 'ask' },
        ]),
      ],
      stairs: [
        narrate('The stairs creak.'),
        set('trust', 2),
        choose([
          { text: 'Ask about the light', to: 'ask' },
          { text: 'Leave', to: 'left' },
        ]),
      ],
      ask: [narrate('You came back.'), end('asked')],
      left: [end('left')],
    },
  });
}

describe('headless session', () => {
  it('records presentations and auto-advances text to a choice', () => {
    const story = lighthouse();
    const play = createHeadlessSession(story, { seed: 4 });
    play.start();
    expect(play.presentations.map((item) => item.kind)).toEqual(['narrate', 'say', 'choice']);
    expect(play.current).toMatchObject({ kind: 'choice' });
    expect(play.presentations[0]).toMatchObject({
      kind: 'narrate',
      text: 'The light has been out for three days.',
    });
    expect(play.session.state.visited.start).toBe(1);
  });

  it('checks presentation text in order and reports a mismatch', () => {
    const play = createHeadlessSession(lighthouse(), { seed: 1 });
    play.start();
    expect(play.expect('light has been out')).toMatchObject({ kind: 'narrate' });
    expect(play.expect('You came.')).toMatchObject({ kind: 'say', speaker: 'mara' });
    expect(() => play.expect('missing')).toThrowError(
      expect.objectContaining({
        name: 'HeadlessAssertionError',
        expected: 'missing',
      }),
    );
  });

  it('chooses by label or zero-based index', () => {
    const play = createHeadlessSession(lighthouse(), { seed: 1 });
    play.start();
    play.choose('Climb the stairs');
    expect(play.current).toMatchObject({ kind: 'choice' });
    expect(play.presentations).toContainEqual(
      expect.objectContaining({ kind: 'narrate', text: 'The stairs creak.' }),
    );
    play.choose(1);
    expect(play.current).toMatchObject({ kind: 'end', endingId: 'left' });
  });

  it('sets variables and saves, loads, and rewinds through a memory store', async () => {
    const story = lighthouse();
    const play = createHeadlessSession(story, { seed: 1 });
    play.start();
    play.choose('Climb the stairs');
    expect(play.current).toMatchObject({ kind: 'choice' });
    await play.save('second-choice');
    play.choose('Ask about the light');
    expect(play.current).toMatchObject({ kind: 'end', endingId: 'asked' });

    await play.load('second-choice');
    expect(play.current).toMatchObject({ kind: 'choice' });
    expect(play.session.state.vars.trust).toBe(2);

    play.rewind(0);
    expect(play.current).toMatchObject({ kind: 'choice' });
    expect(play.session.state.vars.trust).toBe(0);
    play.choose('Climb the stairs');
    expect(play.current).toMatchObject({ kind: 'choice' });
  });

  it('auto-completes components by default and can stop for manual completion', () => {
    const story = defineStory({
      id: 'component-story',
      title: 'Component Story',
      start: 'start',
      components: {
        panel: {
          render() {
            return { element: document.createElement('div'), destroy: () => undefined };
          },
        },
      },
      scenes: {
        start: [custom('panel'), narrate('After.'), end('done')],
      },
    });
    const automatic = createHeadlessSession(story, { seed: 1 });
    automatic.start();
    expect(automatic.presentations.map((item) => item.kind)).toEqual([
      'component',
      'narrate',
      'end',
    ]);

    const manual = createHeadlessSession(story, { seed: 1, autoCompleteComponents: false });
    manual.start();
    expect(manual.current).toMatchObject({ kind: 'component', name: 'panel' });
    manual.advance();
    expect(manual.current).toMatchObject({ kind: 'end', endingId: 'done' });
    expect(manual.presentations).toContainEqual(
      expect.objectContaining({ kind: 'narrate', text: 'After.' }),
    );
  });
});

describe('transcripts', () => {
  it('runs expect, choose, set, save, load, and rewind steps', async () => {
    const result = await runTranscript(
      lighthouse(),
      `
# lighthouse
> start
> expect "The light has been out"
> expect "You came."
> choose "Climb the stairs"
> expect "The stairs creak"
> set trust += 2
> save second
> choose "Ask about the light"
> expect "You came back"
> load second
> choose "Ask about the light"
> expect "You came back"
> rewind 0
> choose "Climb the stairs"
> expect "The stairs creak"
`,
    );
    expect(result.failure).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.steps).toHaveLength(15);
    expect(result.steps.every((step) => step.status === 'passed')).toBe(true);
  });

  it('reports the step, line, expected text, and actual presentation on failure', async () => {
    const result = await runTranscript(
      lighthouse(),
      `# lighthouse
> start
> expect "A different opening"
`,
    );
    expect(result.ok).toBe(false);
    expect(result.failure).toMatchObject({
      step: 2,
      line: 3,
      command: 'expect "A different opening"',
      expected: 'A different opening',
    });
    expect(result.failure?.actual).toContain('The light has been out for three days.');
    expect(result.failure?.message).toContain('Step 2');
    expect(result.steps.at(-1)).toMatchObject({ status: 'failed' });
  });

  it('reports unknown commands and malformed arguments without throwing', async () => {
    const unknown = await runTranscript(lighthouse(), '> teleport away\n');
    expect(unknown.ok).toBe(false);
    expect(unknown.failure?.message).toContain('Unknown transcript command');
    expect(unknown.failure?.line).toBe(1);

    const malformed = await runTranscript(lighthouse(), '> expect nope\n');
    expect(malformed.ok).toBe(false);
    expect(malformed.failure?.message).toContain('expect requires a quoted string');
  });

  it('reports missing saves and out-of-range rewind entries', async () => {
    const missing = await runTranscript(
      lighthouse(),
      `> start
> load nowhere
`,
    );
    expect(missing.ok).toBe(false);
    expect(missing.failure?.message).toContain('nowhere');

    const rewind = await runTranscript(
      lighthouse(),
      `> start
> rewind 9
`,
    );
    expect(rewind.ok).toBe(false);
    expect(rewind.failure?.message).toContain('9');
  });

  it('supports choosing by index and checks endings', async () => {
    const result = await runTranscript(
      lighthouse(),
      `> start
> choose 0
> expect "The stairs creak"
> choose 1
> expect "left"
`,
    );
    expect(result.ok).toBe(true);
  });

  it('wraps a story test with a headless session', async () => {
    const play = await testStory(lighthouse(), async (headless) => {
      headless.start();
      headless.choose('Climb the stairs');
      headless.expect('The stairs creak');
      expect(headless.session.state.scene).toBe('stairs');
    });
    expect(play.current).toMatchObject({ kind: 'choice' });
    expect(play.presentations).toContainEqual(
      expect.objectContaining({ kind: 'narrate', text: 'The stairs creak.' }),
    );
  });
});
