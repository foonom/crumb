import { describe, expect, it, vi } from 'vitest';

import { createMemorySaveStore, loadSession, parseSave, serializeSave, validateSave } from './save';
import { createSession } from './session';
import { bg, choose, defineStory, end, narrate, say, set, show } from './story';
import type { SaveData, StoryConfig, StoryDefinition } from './types';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'save-story',
    title: 'Save Story',
    start: 'start',
    ...config,
  });
}

function choiceStory(): StoryDefinition {
  return makeStory({
    vars: { trust: 1, hasKey: false },
    scenes: {
      start: [
        bg('stairs'),
        show('mara', 'neutral', 'left'),
        narrate('The light is out.'),
        say('mara', 'You came.'),
        choose([
          { text: 'Climb', to: 'left', do: [set('trust', 1, '+=')] },
          { text: 'Wait', to: 'right' },
        ]),
      ],
      left: [narrate('You climb.'), end('left-end')],
      right: [narrate('You wait.'), end('right-end')],
    },
  });
}

function saveAtChoice(story: StoryDefinition): {
  save: SaveData;
  session: ReturnType<typeof createSession>;
} {
  const session = createSession(story, { seed: 7 });
  session.start();
  session.advance();
  session.advance();
  return { save: structuredClone(serializeSave(session)), session };
}

describe('save validation', () => {
  it('accepts a round-tripped save', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    expect(validateSave(save, story)).toEqual([]);
  });

  it('rejects a wrong format version', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const diagnostics = validateSave({ ...save, formatVersion: 2 }, story);
    expect(diagnostics[0]).toMatchObject({ code: 'CRB102', severity: 'error' });
  });

  it('rejects a different story ID', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const diagnostics = validateSave({ ...save, storyId: 'other' }, story);
    expect(diagnostics.some((item) => item.message.includes('other'))).toBe(true);
  });

  it('warns on a story version mismatch', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const diagnostics = validateSave({ ...save, storyVersion: '0.0.1' }, story);
    expect(diagnostics).toContainEqual(
      expect.objectContaining({ code: 'CRB102', severity: 'warning' }),
    );
  });

  it('rejects missing scenes and out-of-range program counters', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const missing = structuredClone(save);
    missing.state.scene = 'missing';
    expect(validateSave(missing, story)).toContainEqual(
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('missing') }),
    );
    const pastEnd = structuredClone(save);
    pastEnd.state.pc = 999;
    expect(validateSave(pastEnd, story).some((item) => item.severity === 'error')).toBe(true);
  });
});

describe('save and load', () => {
  it('round-trips state, stage, timeline, and backlog through JSON', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const raw = JSON.stringify(save);
    const loaded = loadSession(story, raw, { seed: 999 });

    expect(loaded.current).toEqual(
      expect.objectContaining({ kind: 'choice', options: expect.any(Array) }),
    );
    expect(loaded.state).toEqual(save.state);
    expect(loaded.stage).toEqual(save.stage);
    expect(loaded.timeline).toEqual(save.timeline);
    expect(loaded.backlog).toEqual(save.backlog);
  });

  it('reproduces the choice presentation at the same point', () => {
    const story = choiceStory();
    const { session, save } = saveAtChoice(story);
    const loaded = loadSession(story, save);
    expect(loaded.current).toMatchObject({
      kind: 'choice',
      options: session.current?.kind === 'choice' ? session.current.options : [],
    });
  });

  it('continues identically after load', () => {
    const story = choiceStory();
    const { session, save } = saveAtChoice(story);
    const loaded = loadSession(story, save);
    session.choose(0);
    loaded.choose(0);
    expect(loaded.state).toEqual(session.state);
    expect(loaded.current).toMatchObject({
      kind: 'narrate',
      text: session.current?.kind === 'narrate' ? session.current.text : '',
    });
    expect(loaded.backlog).toEqual(session.backlog);
  });

  it('restores text presentations without duplicating the backlog', () => {
    const story = choiceStory();
    const session = createSession(story, { seed: 7 });
    session.start();
    const save = structuredClone(serializeSave(session));
    const loaded = loadSession(story, save);
    expect(loaded.current).toMatchObject({ kind: 'narrate', text: 'The light is out.' });
    expect(loaded.backlog).toHaveLength(1);
    loaded.advance();
    expect(loaded.current).toMatchObject({ kind: 'say', text: 'You came.' });
    expect(loaded.backlog).toHaveLength(2);
  });

  it('rejects corrupt JSON and incompatible saves', () => {
    const story = choiceStory();
    expect(() => loadSession(story, '{not json')).toThrowError(
      expect.objectContaining({ code: 'CRB102' }),
    );
    const { save } = saveAtChoice(story);
    expect(() => loadSession(story, { ...save, formatVersion: 2 })).toThrowError(
      expect.objectContaining({ code: 'CRB102' }),
    );
    expect(() => loadSession(story, { ...save, storyId: 'other' })).toThrowError(
      expect.objectContaining({ code: 'CRB102' }),
    );
  });

  it('reports warnings through the load callback', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const onDiagnostic = vi.fn();
    loadSession(story, { ...save, storyVersion: '0.0.1' }, { onDiagnostic });
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warning' }));
  });

  it('parses JSON strings and rejects invalid payloads', () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    expect(parseSave(JSON.stringify(save))).toEqual(save);
    expect(() => loadSession(story, 'null')).toThrowError(
      expect.objectContaining({ code: 'CRB102' }),
    );
    expect(() => loadSession(story, '[]')).toThrowError(
      expect.objectContaining({ code: 'CRB102' }),
    );
  });
});

describe('memory save store', () => {
  it('stores cloned saves and lists slots', async () => {
    const story = choiceStory();
    const { save } = saveAtChoice(story);
    const store = createMemorySaveStore();
    await store.write('autosave', save);
    const read = await store.read('autosave');
    expect(read).toEqual(save);
    if (read) {
      read.state.vars.trust = 99;
    }
    expect((await store.read('autosave'))?.state.vars.trust).toBe(1);
    expect(await store.list()).toEqual([
      expect.objectContaining({ id: 'autosave', storyId: 'save-story', scene: 'start' }),
    ]);
    await store.delete('autosave');
    expect(await store.read('autosave')).toBeNull();
    expect(store.snapshot()).toEqual({});
  });
});
