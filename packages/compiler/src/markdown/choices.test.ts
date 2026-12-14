import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import expectedCommands from '../../../../fixtures/expected/commands.json';
import { compileMarkdown } from './scenes';

const FILE = 'story/main.crumb.md';

const FRONTMATTER = `---
id: test-story
title: Test Story
start: start
vars: { trust: 1, hasKey: false }
characters:
  mara: { name: Mara }
---
`;

function story(body: string): string {
  return `${FRONTMATTER}${body}`;
}

function compile(body: string, file = FILE) {
  return compileMarkdown(story(body), { file });
}

function codes(result: ReturnType<typeof compile>): string[] {
  return result.diagnostics.map((diagnostic) => diagnostic.code);
}

function withoutSources(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutSources);
  }
  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'source') {
        continue;
      }
      result[key] = withoutSources(item);
    }
    return result;
  }
  return value;
}

describe('Markdown choices', () => {
  it('compiles choice groups, conditions, and per-choice effects', () => {
    const result = compile(
      [
        '## start',
        '- [Climb the stairs](stairs)',
        '- [Ask about the light](ask) if trust >= 1',
        '  ::set trust += 1',
        '  ::run recordVisit',
      ].join('\n'),
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start).toEqual([
      {
        type: 'choice',
        options: [
          { text: 'Climb the stairs', to: 'stairs' },
          {
            text: 'Ask about the light',
            to: 'ask',
            when: {
              type: 'binary',
              operator: '>=',
              left: { type: 'variable', name: 'trust' },
              right: { type: 'literal', value: 1 },
            },
            do: [
              {
                type: 'set',
                name: 'trust',
                op: '+=',
                value: 1,
                source: { file: FILE, line: 12 },
              },
              { type: 'run', handler: 'recordVisit', source: { file: FILE, line: 13 } },
            ],
          },
        ],
        source: { file: FILE, line: 10 },
      },
    ]);
  });

  it('reports list items that are not choices and empty labels', () => {
    const result = compile(
      ['## start', '- Not a choice', '- [](nowhere)', '- [Fine](ok)'].join('\n'),
    );

    expect(codes(result)).toEqual(['CRB008', 'CRB008']);
    expect(result.scenes.start).toEqual([
      {
        type: 'choice',
        options: [{ text: 'Fine', to: 'ok' }],
        source: { file: FILE, line: 10 },
      },
    ]);
  });

  it('reports a malformed condition at the choice line', () => {
    const result = compile('## start\n- [Go](next) if trust >=\n');

    expect(codes(result)).toEqual(['CRB004']);
    expect(result.diagnostics[0]).toMatchObject({ file: FILE, line: 10 });
    expect(result.scenes.start).toEqual([]);
  });
});

describe('Markdown directives', () => {
  it('maps every directive to the shared command shape', () => {
    const result = compile(
      [
        '## start',
        '::set hasKey = true',
        '::set inventory = ["key"]',
        '::set note = null',
        '::set trust += 1',
        '::bg lighthouse-stairs 250',
        '::music wind loop 500',
        '::sfx creak',
        '::stopMusic 500',
        '::show mara neutral left 100',
        '::hide mara 300',
        '::wait 250',
        '::run recordVisit',
        '::custom inventory { "mode": "inspect" }',
        '::end ending-lamp',
      ].join('\n'),
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start).toEqual([
      { type: 'set', name: 'hasKey', op: '=', value: true, source: { file: FILE, line: 10 } },
      {
        type: 'set',
        name: 'inventory',
        op: '=',
        value: ['key'],
        source: { file: FILE, line: 11 },
      },
      { type: 'set', name: 'note', op: '=', value: null, source: { file: FILE, line: 12 } },
      { type: 'set', name: 'trust', op: '+=', value: 1, source: { file: FILE, line: 13 } },
      {
        type: 'bg',
        asset: 'lighthouse-stairs',
        fade: 250,
        source: { file: FILE, line: 14 },
      },
      {
        type: 'music',
        asset: 'wind',
        loop: true,
        fade: 500,
        source: { file: FILE, line: 15 },
      },
      { type: 'sfx', asset: 'creak', source: { file: FILE, line: 16 } },
      { type: 'stopMusic', fade: 500, source: { file: FILE, line: 17 } },
      {
        type: 'show',
        character: 'mara',
        expression: 'neutral',
        position: 'left',
        fade: 100,
        source: { file: FILE, line: 18 },
      },
      { type: 'hide', character: 'mara', fade: 300, source: { file: FILE, line: 19 } },
      { type: 'wait', ms: 250, source: { file: FILE, line: 20 } },
      { type: 'run', handler: 'recordVisit', source: { file: FILE, line: 21 } },
      {
        type: 'custom',
        name: 'inventory',
        props: { mode: 'inspect' },
        source: { file: FILE, line: 22 },
      },
      { type: 'end', endingId: 'ending-lamp', source: { file: FILE, line: 23 } },
    ]);
  });

  it('compiles set expressions that are not JSON literals', () => {
    const result = compile('## start\n::set trust = trust + 1\n');

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start?.[0]).toMatchObject({
      type: 'set',
      name: 'trust',
      op: '=',
      value: {
        type: 'binary',
        operator: '+',
        left: { type: 'variable', name: 'trust' },
        right: { type: 'literal', value: 1 },
      },
    });
  });

  it('compiles if/else blocks with nested directives and choices', () => {
    const result = compile(
      [
        '## start',
        '::if trust >= 2',
        '**Mara:** The stairs hold.',
        '::else',
        '::if hasKey',
        '**Mara:** You have the key.',
        '::endif',
        '::endif',
        '',
        '- [Go](next)',
      ].join('\n'),
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start).toEqual([
      {
        type: 'if',
        condition: {
          type: 'binary',
          operator: '>=',
          left: { type: 'variable', name: 'trust' },
          right: { type: 'literal', value: 2 },
        },
        consequent: [
          {
            type: 'say',
            speaker: 'mara',
            text: 'The stairs hold.',
            source: { file: FILE, line: 11 },
          },
        ],
        alternate: [
          {
            type: 'if',
            condition: { type: 'variable', name: 'hasKey' },
            consequent: [
              {
                type: 'say',
                speaker: 'mara',
                text: 'You have the key.',
                source: { file: FILE, line: 14 },
              },
            ],
            source: { file: FILE, line: 13 },
          },
        ],
        source: { file: FILE, line: 10 },
      },
      {
        type: 'choice',
        options: [{ text: 'Go', to: 'next' }],
        source: { file: FILE, line: 18 },
      },
    ]);
  });

  it('reports structural directive errors with sources', () => {
    const result = compile(
      [
        '## start',
        '::if trust >= 1',
        '**Mara:** One.',
        '::else',
        '::else',
        '::endif',
        '',
        '::endif',
        '::unknown thing',
        '::wait soon',
        '::show',
      ].join('\n'),
    );

    const messages = result.diagnostics.map((diagnostic) => diagnostic.message).join('\n');
    expect(codes(result)).toEqual(['CRB008', 'CRB008', 'CRB008', 'CRB008', 'CRB008']);
    expect(messages).toMatch(/Unexpected ::else/);
    expect(messages).toMatch(/Unexpected ::endif/);
    expect(messages).toMatch(/Unknown directive "::unknown"/);
    expect(messages).toMatch(/::wait expects milliseconds/);
    expect(messages).toMatch(/requires a character ID/);
    expect(result.diagnostics.every((diagnostic) => diagnostic.line !== undefined)).toBe(true);
  });

  it('reports a missing ::endif and keeps the compiled branch', () => {
    const result = compile('## start\n::if trust >= 1\n**Mara:** One.\n');

    expect(codes(result)).toEqual(['CRB008']);
    expect(result.diagnostics[0]?.message).toMatch(/missing a matching ::endif/);
    expect(result.scenes.start?.[0]).toMatchObject({ type: 'if' });
  });
});

describe('golden lighthouse Markdown fixture', () => {
  it('compiles to the expected command list', () => {
    const file = 'fixtures/lighthouse/main.crumb.md';
    const source = readFileSync(
      new URL('../../../../fixtures/lighthouse/main.crumb.md', import.meta.url),
      'utf8',
    );
    const result = compileMarkdown(source, { file });

    expect(result.diagnostics).toEqual([]);
    expect(withoutSources(result.scenes)).toEqual(expectedCommands.scenes);
  });
});

describe('Markdown expression diagnostics', () => {
  it('reports undefined variables in conditions and set values at the exact token', () => {
    const result = compile(
      ['## start', '- [Go](next) if trsut > 0', '::set trust = trsut + 1'].join('\n'),
    );

    expect(codes(result)).toEqual(['CRB003', 'CRB003']);
    expect(result.diagnostics[0]).toMatchObject({
      file: FILE,
      line: 10,
      column: 17,
      length: 5,
      suggestion: 'Did you mean "trust"?',
    });
    expect(result.diagnostics[1]).toMatchObject({
      file: FILE,
      line: 11,
      column: 15,
      length: 5,
      suggestion: 'Did you mean "trust"?',
    });
  });

  it('reports condition type errors at the operator', () => {
    const result = compile('## start\n::if trust + "x" > 0\n::endif\n');

    expect(codes(result)).toEqual(['CRB004']);
    expect(result.diagnostics[0]).toMatchObject({
      file: FILE,
      line: 10,
      column: 12,
      length: 1,
    });
  });
});
