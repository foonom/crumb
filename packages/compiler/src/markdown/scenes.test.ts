import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseMarkdown, slugifySceneId } from './parse';
import { compileMarkdown, extractScenes } from './scenes';

const FILE = 'story/main.crumb.md';

const FRONTMATTER = `---
id: test-story
title: Test Story
start: start
characters:
  mara:
    name: Mara
    color: "#d8a657"
---
`;

function story(body: string): string {
  return `${FRONTMATTER}${body}`;
}

function compile(body: string, file = FILE) {
  return compileMarkdown(story(body), { file });
}

function diagnosticsOf(result: ReturnType<typeof compile>) {
  return result.diagnostics.map((diagnostic) => diagnostic.code);
}

describe('parseMarkdown', () => {
  it('parses headings, paragraphs, lists, and directives with source lines', () => {
    const document = parseMarkdown(
      [
        '# The Lighthouse',
        '',
        '## start',
        'The light is out.',
        '',
        '- [Go](next)',
        '  ::set trust += 1',
        '',
        '::goto next',
        '',
      ].join('\n'),
      { file: FILE, lineOffset: 5 },
    );

    expect(document.diagnostics).toEqual([]);
    expect(document.blocks).toHaveLength(5);
    expect(document.blocks[0]).toMatchObject({
      type: 'heading',
      depth: 1,
      text: 'The Lighthouse',
      line: 6,
      column: 1,
      source: { file: FILE, line: 6 },
    });
    expect(document.blocks[1]).toMatchObject({
      type: 'heading',
      depth: 2,
      text: 'start',
      id: 'start',
      line: 8,
      source: { file: FILE, line: 8 },
    });
    expect(document.blocks[2]).toMatchObject({
      type: 'paragraph',
      text: 'The light is out.',
      line: 9,
      source: { file: FILE, line: 9 },
    });
    expect(document.blocks[3]).toMatchObject({ type: 'list', ordered: false, line: 11 });
    const list = document.blocks[3];
    expect(list?.type).toBe('list');
    if (list?.type === 'list') {
      expect(list.items).toHaveLength(1);
      expect(list.items[0]).toMatchObject({ text: '[Go](next)', line: 11, column: 1 });
      expect(list.items[0]?.blocks[0]).toMatchObject({
        type: 'directive',
        name: 'set',
        argument: 'trust += 1',
        line: 12,
      });
    }
    expect(document.blocks[4]).toMatchObject({
      type: 'directive',
      name: 'goto',
      argument: 'next',
      line: 14,
    });
  });

  it('treats a later --- as a thematic break rather than frontmatter', () => {
    const document = parseMarkdown('## start\nBefore.\n\n---\n\nAfter.\n', { file: FILE });

    expect(document.blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'thematicBreak',
      'paragraph',
    ]);
  });

  it('ignores HTML comments and keeps paragraph line numbers stable', () => {
    const document = parseMarkdown(
      [
        '<!-- a comment -->',
        '',
        'The light',
        'has been out.',
        '<!--',
        'multi line',
        '-->',
        '',
        'It is cold.',
      ].join('\n'),
      { file: FILE },
    );

    expect(document.blocks).toHaveLength(2);
    expect(document.blocks[0]).toMatchObject({
      type: 'paragraph',
      text: 'The light has been out.',
      line: 3,
    });
    expect(document.blocks[1]).toMatchObject({ type: 'paragraph', text: 'It is cold.', line: 9 });
  });

  it('supports explicit scene IDs and CommonMark closing hashes', () => {
    const document = parseMarkdown('## The Stairs! {#stairs}\nUp.\n\n## Top ##\nDone.\n', {
      file: FILE,
    });

    expect(document.blocks[0]).toMatchObject({
      type: 'heading',
      text: 'The Stairs!',
      id: 'stairs',
    });
    expect(document.blocks[2]).toMatchObject({ type: 'heading', text: 'Top', id: 'top' });
  });

  it('slugifies heading text deterministically', () => {
    expect(slugifySceneId('The Stairs!')).toBe('the-stairs');
    expect(slugifySceneId('  A  *long*  night  ')).toBe('a-long-night');
    expect(slugifySceneId('Café déjà vu')).toBe('cafe-deja-vu');
    expect(slugifySceneId('---')).toBe('');
  });
});

describe('compileMarkdown scenes', () => {
  it('creates scenes from level-two headings and ignores document headings', () => {
    const result = compile(
      [
        '# The Lighthouse',
        '',
        '## The Start',
        'The light is out.',
        '',
        '## The Stairs! {#stairs}',
        'Up.',
      ].join('\n'),
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.sceneList.map((scene) => scene.id)).toEqual(['the-start', 'stairs']);
    expect(result.sceneList.map((scene) => scene.name)).toEqual(['The Start', 'The Stairs!']);
    expect(Object.keys(result.scenes)).toEqual(['the-start', 'stairs']);
    expect(result.scenes.stairs).toEqual([
      {
        type: 'narrate',
        text: 'Up.',
        source: { file: FILE, line: 16 },
      },
    ]);
  });

  it('reports duplicate scene IDs as CRB002 at the duplicate heading', () => {
    const result = compile(
      ['## start', 'First.', '', '## start', 'Second.', '', '## other', 'Third.'].join('\n'),
    );

    const duplicate = result.diagnostics.find((diagnostic) => diagnostic.code === 'CRB002');
    expect(duplicate).toMatchObject({
      severity: 'error',
      file: FILE,
      line: 13,
      column: 1,
    });
    expect(duplicate?.message).toMatch(/start/);
    expect(result.sceneList.map((scene) => scene.id)).toEqual(['start', 'start', 'other']);
    expect(result.scenes.start?.[0]).toMatchObject({ text: 'First.' });
  });

  it('compiles narration and dialogue paragraphs', () => {
    const result = compile(
      [
        '## start',
        'The light has been out for three days.',
        '',
        '**Mara:** You came. Trust: {{ trust }}.',
        '',
        '**mara:** By character id.',
      ].join('\n'),
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start).toEqual([
      {
        type: 'narrate',
        text: 'The light has been out for three days.',
        source: { file: FILE, line: 11 },
      },
      {
        type: 'say',
        speaker: 'mara',
        text: 'You came. Trust: {{ trust }}.',
        source: { file: FILE, line: 13 },
      },
      {
        type: 'say',
        speaker: 'mara',
        text: 'By character id.',
        source: { file: FILE, line: 15 },
      },
    ]);
  });

  it('preserves inline Markdown and interpolation in prose', () => {
    const result = compile(
      '## start\nThe *light* has been **out** for `three` days.\n\n**Mara:** Read [the note](https://example.com) and \\{{ trust }}.\n',
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start).toEqual([
      {
        type: 'narrate',
        text: 'The *light* has been **out** for `three` days.',
        source: { file: FILE, line: 11 },
      },
      {
        type: 'say',
        speaker: 'mara',
        text: 'Read [the note](https://example.com) and \\{{ trust }}.',
        source: { file: FILE, line: 13 },
      },
    ]);
  });

  it('resolves speakers by display name and warns about unknown speakers', () => {
    const result = compile('## start\n**Mara:** Hello.\n\n**Ghost:** Boo.\n');

    expect(result.scenes.start?.[0]).toMatchObject({
      type: 'say',
      speaker: 'mara',
      text: 'Hello.',
    });
    expect(result.scenes.start?.[1]).toMatchObject({ type: 'say', speaker: 'Ghost', text: 'Boo.' });

    const warning = result.diagnostics.find((diagnostic) => diagnostic.severity === 'warning');
    expect(warning).toMatchObject({ code: 'CRB013', file: FILE, line: 13, column: 3 });
    expect(warning?.message).toMatch(/Unknown speaker "Ghost"/);
  });

  it('keeps source lines correct after YAML frontmatter', () => {
    const file = 'fixtures/lighthouse/main.crumb.md';
    const source = readFileSync(
      new URL('../../../../fixtures/lighthouse/main.crumb.md', import.meta.url),
      'utf8',
    );
    const result = compileMarkdown(source, { file });

    const start = result.sceneList.find((scene) => scene.id === 'start');
    expect(start?.source).toEqual({ file, line: 28 });
    expect(result.scenes.start?.slice(0, 2)).toEqual([
      {
        type: 'narrate',
        text: 'The light has been out for three days.',
        source: { file, line: 29 },
      },
      {
        type: 'say',
        speaker: 'mara',
        text: 'You came. Trust: {{ trust }}.',
        source: { file, line: 31 },
      },
    ]);
    expect(result.scenes.ask?.at(-1)).toEqual({
      type: 'goto',
      to: 'start',
      source: { file, line: 63 },
    });
  });

  it('handles BOM and CRLF input without shifting lines', () => {
    const source = `\uFEFF---\r\nid: test-story\r\ntitle: Test Story\r\nstart: start\r\n---\r\n## start\r\nHello.\r\n`;
    const result = compileMarkdown(source, { file: FILE });

    expect(result.diagnostics).toEqual([]);
    expect(result.sceneList[0]).toMatchObject({ id: 'start', source: { file: FILE, line: 6 } });
    expect(result.scenes.start).toEqual([
      { type: 'narrate', text: 'Hello.', source: { file: FILE, line: 7 } },
    ]);
  });

  it('compiles lists and directives without turning them into narration', () => {
    const result = compile(
      ['## start', '- [Climb](stairs)', '  ::set trust += 1', '', '::goto stairs'].join('\n'),
    );

    expect(result.scenes.start).toEqual([
      {
        type: 'choice',
        options: [
          {
            text: 'Climb',
            to: 'stairs',
            do: [
              {
                type: 'set',
                name: 'trust',
                op: '+=',
                value: 1,
                source: { file: FILE, line: 12 },
              },
            ],
          },
        ],
        source: { file: FILE, line: 11 },
      },
      { type: 'goto', to: 'stairs', source: { file: FILE, line: 14 } },
    ]);
  });

  it('exposes a normalized story alongside the scene list', () => {
    const result = compile('## start\nHello.\n');

    expect(result.config).toMatchObject({ id: 'test-story', start: 'start' });
    expect(result.story).toMatchObject({
      id: 'test-story',
      title: 'Test Story',
      start: 'start',
      scenes: { start: [{ type: 'narrate', text: 'Hello.' }] },
    });
  });

  it('extracts scenes directly from a parsed document', () => {
    const document = parseMarkdown('## start\nHello.\n', { file: FILE });
    const result = extractScenes(document, {
      characters: { mara: { name: 'Mara' } },
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.sceneList[0]).toMatchObject({ id: 'start', name: 'start' });
    expect(result.scenes.start).toEqual([
      { type: 'narrate', text: 'Hello.', source: { file: FILE, line: 2 } },
    ]);
  });

  it('accepts a character map directly and auto-detects frontmatter when parsing', () => {
    const document = parseMarkdown(story('## start\n**Mara:** Hello.\n'), { file: FILE });
    const result = extractScenes(document, { mara: { name: 'Mara' } });

    expect(document.lineOffset).toBe(9);
    expect(result.diagnostics).toEqual([]);
    expect(result.scenes.start?.[0]).toMatchObject({ type: 'say', speaker: 'mara' });
  });

  it('surfaces frontmatter diagnostics but still compiles prose', () => {
    const result = compileMarkdown('---\nid: x\ntitle: T\n---\n## start\nHello.\n', { file: FILE });

    expect(diagnosticsOf(result)).toContain('CRB009');
    expect(result.scenes.start).toEqual([
      { type: 'narrate', text: 'Hello.', source: { file: FILE, line: 6 } },
    ]);
  });
});
