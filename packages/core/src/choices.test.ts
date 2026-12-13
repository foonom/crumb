import { describe, expect, it } from 'vitest';

import { createSession } from './session';
import { choose, defineStory, end, narrate, run, say, set } from './story';
import type { ChoicePresentation, ExpressionNode, StoryConfig, StoryDefinition } from './types';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'choice-story',
    title: 'Choice Story',
    start: 'start',
    ...config,
  });
}

const trust: ExpressionNode = { type: 'variable', name: 'trust' };
const one: ExpressionNode = { type: 'literal', value: 1 };
const trustAtLeastOne: ExpressionNode = {
  type: 'binary',
  operator: '>=',
  left: trust,
  right: one,
};

function currentChoice(story: StoryDefinition): ChoicePresentation {
  const session = createSession(story, { seed: 1 });
  session.start();
  if (session.current?.kind !== 'choice') {
    throw new Error('Expected a choice presentation.');
  }
  return session.current;
}

describe('choices', () => {
  it('filters unavailable options by default', () => {
    const story = makeStory({
      vars: { trust: 0 },
      scenes: {
        start: [
          choose([
            { text: 'Always', to: 'ending' },
            { text: 'Trusted', to: 'ending', when: trustAtLeastOne },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const choice = currentChoice(story);
    expect(choice.options.map((option) => option.text)).toEqual(['Always']);
  });

  it('can show unavailable options as disabled', () => {
    const story = makeStory({
      vars: { trust: 0 },
      player: { showUnavailableChoices: true },
      scenes: {
        start: [
          choose([
            { text: 'Always', to: 'ending' },
            { text: 'Trusted', to: 'ending', when: trustAtLeastOne },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const choice = currentChoice(story);
    expect(choice.options).toEqual([
      { text: 'Always', to: 'ending' },
      { text: 'Trusted', to: 'ending', disabled: true },
    ]);
  });

  it('runs per-choice effects and then enters the target scene', () => {
    const story = makeStory({
      vars: { trust: 0 },
      handlers: {
        bump(ctx) {
          ctx.set('trust', 1, '+=');
        },
      },
      scenes: {
        start: [
          choose([
            {
              text: 'Help',
              to: 'ending',
              do: [set('trust', 2, '+='), run('bump')],
            },
          ]),
        ],
        ending: [narrate('Thanks.'), end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    session.choose(0);
    expect(session.state.vars.trust).toBe(3);
    expect(session.state.scene).toBe('ending');
    expect(session.state.visited.ending).toBe(1);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'Thanks.' });
  });

  it('supports blocking commands in choice effects', () => {
    const story = makeStory({
      scenes: {
        start: [
          choose([
            {
              text: 'Open the bag',
              to: 'ending',
              do: [narrate('You find a key.')],
            },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    session.choose(0);
    expect(session.current).toMatchObject({ kind: 'narrate', text: 'You find a key.' });
    // The synthetic scene has not visited the ending yet.
    expect(session.state.visited.ending).toBeUndefined();
    session.advance();
    expect(session.state.scene).toBe('ending');
    expect(session.state.visited.ending).toBe(1);
    expect(session.current).toMatchObject({ kind: 'end' });
  });

  it('rejects invalid and disabled options', () => {
    const story = makeStory({
      vars: { trust: 0 },
      player: { showUnavailableChoices: true },
      scenes: {
        start: [
          choose([
            { text: 'Available', to: 'ending' },
            { text: 'Locked', to: 'ending', when: trustAtLeastOne },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(() => session.choose(2)).toThrowError(expect.objectContaining({ code: 'CRB101' }));
    expect(() => session.choose(1)).toThrowError(expect.objectContaining({ code: 'CRB101' }));
    expect(() => session.choose(-1)).toThrowError(expect.objectContaining({ code: 'CRB101' }));
    session.choose(0);
    expect(session.current).toMatchObject({ kind: 'end' });
  });

  it('fails clearly when no options are available', () => {
    const story = makeStory({
      vars: { trust: 0 },
      scenes: {
        start: [choose([{ text: 'Locked', to: 'ending', when: trustAtLeastOne }])],
        ending: [end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    expect(() => session.start()).toThrowError(expect.objectContaining({ code: 'CRB103' }));
  });

  it('does not allow advancing a choice', () => {
    const story = makeStory({
      scenes: { start: [choose([{ text: 'Go', to: 'ending' }])], ending: [end('done')] },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(() => session.advance()).toThrowError(expect.objectContaining({ code: 'CRB101' }));
  });

  it('keeps hidden choices unselectable after a visible choice changes state', () => {
    const story = makeStory({
      vars: { trust: 0, allowed: false },
      player: { showUnavailableChoices: true },
      scenes: {
        start: [
          choose([
            {
              text: 'Earn trust',
              to: 'ask',
              do: [set('trust', 1, '+='), set('allowed', true)],
            },
            { text: 'Ask now', to: 'ask', when: { type: 'variable', name: 'allowed' } },
          ]),
        ],
        ask: [say('mara', 'Fine.'), end('done')],
      },
    });
    const session = createSession(story, { seed: 1 });
    session.start();
    expect(session.current).toMatchObject({
      kind: 'choice',
      options: [
        { text: 'Earn trust', to: 'ask' },
        { text: 'Ask now', to: 'ask', disabled: true },
      ],
    });
    session.choose(0);
    expect(session.state.vars).toMatchObject({ trust: 1, allowed: true });
    expect(session.current).toMatchObject({ kind: 'say', text: 'Fine.' });
  });
});
