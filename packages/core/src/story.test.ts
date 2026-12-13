import { describe, expect, it } from 'vitest';

import {
  bg,
  choose,
  custom,
  defineStory,
  end,
  goto,
  ifThen,
  music,
  narrate,
  run,
  say,
  set,
  show,
  stopMusic,
  wait,
} from './story';
import type { Command, ExpressionNode, StoryConfig, StoryDefinition } from './types';
import { validateSceneIds, validateStory } from './validate';

function makeStory(config: Partial<StoryConfig> = {}): StoryDefinition {
  return defineStory({
    id: 'the-lighthouse',
    title: 'The Lighthouse',
    start: 'start',
    ...config,
  });
}

function codes(story: StoryDefinition): string[] {
  return validateStory(story).map((diagnostic) => diagnostic.code);
}

const variableTrust: ExpressionNode = { type: 'variable', name: 'trust' };
const literalOne: ExpressionNode = { type: 'literal', value: 1 };
const trustAtLeastOne: ExpressionNode = {
  type: 'binary',
  operator: '>=',
  left: variableTrust,
  right: literalOne,
};

function linearStory(): StoryDefinition {
  return makeStory({
    vars: { trust: 1 },
    scenes: {
      start: [narrate('Hello.'), choose([{ text: 'Go', to: 'ending' }])],
      ending: [end('done')],
    },
  });
}

describe('defineStory', () => {
  it('applies player, build, and version defaults', () => {
    const story = makeStory();
    expect(story.version).toBe('0.1.0');
    expect(story.player).toEqual({
      presentation: 'vn',
      rewind: 'choices',
      textSpeed: 'normal',
      autoAdvance: false,
      showUnavailableChoices: false,
    });
    expect(story.build).toEqual({ targets: ['web'], appId: 'com.crumb.the-lighthouse' });
    expect(story.vars).toEqual({});
    expect(story.scenes).toEqual({});
  });

  it('merges partial config without sharing mutable defaults', () => {
    const first = makeStory({
      player: { presentation: 'reader' },
      build: { targets: ['android'] },
    });
    const second = makeStory();
    expect(first.player.presentation).toBe('reader');
    expect(second.player.presentation).toBe('vn');
    expect(first.build.targets).toEqual(['android']);
    second.build.targets.push('windows');
    expect(first.build.targets).toEqual(['android']);
  });

  it('builds command objects with stable optional fields', () => {
    const commands: Command[] = [
      bg('stairs', 300),
      music('wind', true, 500),
      stopMusic(250),
      show('mara', undefined, 'left'),
      wait(250),
      set('trust', 1, '+='),
      custom('inventory', { mode: 'inspect' }),
      ifThen(trustAtLeastOne, [narrate('Yes.')]),
    ];
    expect(commands).toEqual([
      { type: 'bg', asset: 'stairs', fade: 300 },
      { type: 'music', asset: 'wind', loop: true, fade: 500 },
      { type: 'stopMusic', fade: 250 },
      { type: 'show', character: 'mara', position: 'left' },
      { type: 'wait', ms: 250 },
      { type: 'set', name: 'trust', op: '+=', value: 1 },
      { type: 'custom', name: 'inventory', props: { mode: 'inspect' } },
      {
        type: 'if',
        condition: trustAtLeastOne,
        consequent: [{ type: 'narrate', text: 'Yes.' }],
      },
    ]);
  });

  it('exports helper aliases for the fixture surface', () => {
    expect(say('mara', 'Hi')).toEqual({ type: 'say', speaker: 'mara', text: 'Hi' });
    expect(goto('stairs')).toEqual({ type: 'goto', to: 'stairs' });
    expect(run('recordVisit')).toEqual({ type: 'run', handler: 'recordVisit' });
  });
});

describe('validateStory', () => {
  it('accepts a clean linear story', () => {
    expect(validateStory(linearStory())).toEqual([]);
  });

  it('detects duplicate scene IDs before they reach the object map', () => {
    const diagnostics = validateSceneIds(['start', 'stairs', 'start', 'stairs']);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['CRB002', 'CRB002']);
  });

  it('reports a missing start field', () => {
    const story = makeStory({ start: '', scenes: { start: [end('done')] } });
    expect(codes(story)).toContain('CRB009');
  });

  it('reports an unknown start scene', () => {
    const story = makeStory({ start: 'missing', scenes: { start: [end('done')] } });
    expect(codes(story)).toContain('CRB001');
  });

  it('suggests the closest scene for a misspelled choice target', () => {
    const story = makeStory({
      scenes: {
        start: [choose([{ text: 'Climb', to: 'stair' }])],
        stairs: [end('done')],
      },
    });
    const diagnostic = validateStory(story).find((item) => item.code === 'CRB001');
    expect(diagnostic?.message).toContain('stair');
    expect(diagnostic?.suggestion).toContain('stairs');
  });

  it('reports dead-end scenes', () => {
    const story = makeStory({
      scenes: {
        start: [narrate('Nowhere to go.')],
        ending: [end('done')],
      },
    });
    expect(codes(story)).toContain('CRB005');
  });

  it('reports unreachable scenes as warnings', () => {
    const story = makeStory({
      scenes: {
        start: [end('done')],
        orphan: [end('unused')],
      },
    });
    const diagnostic = validateStory(story).find((item) => item.code === 'CRB006');
    expect(diagnostic?.severity).toBe('warning');
  });

  it('reports undefined variables and bad expression types', () => {
    const story = makeStory({
      vars: { trust: 1 },
      scenes: {
        start: [
          ifThen(
            {
              type: 'binary',
              operator: '>=',
              left: { type: 'variable', name: 'trsut' },
              right: literalOne,
            },
            [narrate('Typo.')],
            [narrate('Typo.')],
          ),
          set('trust', 'one'),
          end('done'),
        ],
      },
    });
    const result = codes(story);
    expect(result).toContain('CRB003');
    expect(result).toContain('CRB004');
  });

  it('requires conditions to be boolean', () => {
    const story = makeStory({
      vars: { trust: 1 },
      scenes: {
        start: [ifThen(variableTrust, [narrate('Yes.')], [narrate('No.')]), end('done')],
      },
    });
    expect(codes(story)).toContain('CRB004');
  });

  it('reports unknown handlers and components', () => {
    const story = makeStory({
      scenes: {
        start: [run('missing'), custom('lost'), end('done')],
      },
    });
    expect(codes(story).filter((code) => code === 'CRB011')).toHaveLength(2);
  });

  it('reports unknown goto targets', () => {
    const story = makeStory({ scenes: { start: [goto('nowhere')] } });
    expect(codes(story)).toContain('CRB001');
  });
});
