import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { DEFAULT_STORY_CONFIG, validateStoryConfig } from './config';
import { parseFrontmatter } from './frontmatter';

const FILE = 'story/main.crumb.md';

function parse(source: string, file = FILE) {
  return parseFrontmatter(source, { file });
}

function validate(source: string, file = FILE) {
  const result = parse(source, file);
  return { result, ...validateStoryConfig(result) };
}

function codes(diagnostics: readonly { code: string }[]): string[] {
  return diagnostics.map((diagnostic) => diagnostic.code);
}

const VALID_SOURCE = `---
id: the-lighthouse
title: The Lighthouse
start: start
vars:
  trust: 2
  hasKey: false
  inventory: []
  note: ""
  meta:
    night: true
characters:
  mara:
    name: Mara
    color: "#d8a657"
player:
  presentation: vn
  rewind: "choices"
  textSpeed: fast
  autoAdvance: true
  showUnavailableChoices: true
build:
  targets: [web, windows, android]
  appId: com.example.lighthouse
extensions: story/extensions.ts
---
# The Lighthouse

## start
The light has been out for three days.
`;

describe('parseFrontmatter', () => {
  it('extracts config, body, line offset, and locations', () => {
    const result = parse(VALID_SOURCE);

    expect(result.diagnostics).toEqual([]);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.lineOffset).toBe(26);
    expect(result.body.startsWith('# The Lighthouse\n')).toBe(true);
    expect(result.body).toContain('The light has been out for three days.');
    expect(result.data).toMatchObject({
      id: 'the-lighthouse',
      vars: { trust: 2, hasKey: false, inventory: [] },
      build: { targets: ['web', 'windows', 'android'] },
    });

    expect(result.locate([])).toMatchObject({ file: FILE, line: 2, column: 1 });
    expect(result.locate(['player', 'rewind'])).toMatchObject({
      file: FILE,
      line: 18,
      column: 3,
    });
    expect(result.locate('player.rewind')).toMatchObject({
      file: FILE,
      line: 18,
      column: 3,
    });
    expect(result.locate(['build', 'targets', 1])).toMatchObject({
      file: FILE,
      line: 23,
      column: 18,
    });
  });

  it('returns the whole document when there is no frontmatter', () => {
    const source = '# A story\n\n---\n\nA thematic break, not config.\n';
    const result = parse(source);

    expect(result.hasFrontmatter).toBe(false);
    expect(result.lineOffset).toBe(0);
    expect(result.body).toBe(source);
    expect(result.data).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  it('tolerates a UTF-8 BOM and CRLF line endings', () => {
    const result = parse('\uFEFF---\r\nid: x\r\ntitle: T\r\nstart: s\r\n---\r\nBody\r\n');

    expect(result.diagnostics).toEqual([]);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.lineOffset).toBe(5);
    expect(result.body).toBe('Body\r\n');
    expect(result.data).toMatchObject({ id: 'x' });
    expect(result.locate(['title'])).toMatchObject({ line: 3, column: 1 });
  });

  it('reports malformed YAML as CRB010 with a source position', () => {
    const result = parse('---\nid: [unclosed\ntitle: T\n---\nBody\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.diagnostics[0]).toMatchObject({
      severity: 'error',
      file: FILE,
      line: 3,
      column: 1,
    });
    expect(result.data).toBeUndefined();
    expect(result.body).toBe('Body\n');
  });

  it('rejects duplicate keys as CRB010', () => {
    const result = parse('---\nid: one\nid: two\ntitle: T\nstart: s\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.diagnostics[0]?.message).toMatch(/unique/i);
    expect(result.diagnostics[0]).toMatchObject({ file: FILE, line: 3, column: 1 });
  });

  it('rejects anchors and aliases', () => {
    const result = parse('---\nid: &story one\ntitle: *story\nstart: s\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010', 'CRB010']);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message).join(' ')).toMatch(
      /anchors/i,
    );
    expect(result.diagnostics.map((diagnostic) => diagnostic.message).join(' ')).toMatch(
      /aliases/i,
    );
    expect(result.data).toBeUndefined();
  });

  it('rejects block scalars', () => {
    const result = parse('---\nid: x\ntitle: |\n  The Lighthouse\nstart: s\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.diagnostics[0]?.message).toMatch(/block scalar/i);
    expect(result.data).toBeUndefined();
  });

  it('rejects custom tags', () => {
    const result = parse('---\nid: !story x\ntitle: T\nstart: s\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.diagnostics[0]?.message).toMatch(/tag/i);
    expect(result.data).toBeUndefined();
  });

  it('allows explicit standard tags on JSON-compatible values', () => {
    const { result, config, diagnostics } = validate(
      '---\nid: !!str x\ntitle: T\nstart: s\nvars:\n  count: !!int 2\n---\n',
    );

    expect(result.diagnostics).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(config.id).toBe('x');
    expect(config.vars.count).toBe(2);
  });

  it('rejects merge keys and non-string mapping keys', () => {
    const merged = parse('---\nid: x\ntitle: T\nstart: s\nvars:\n  <<: { trust: 1 }\n---\n');
    expect(codes(merged.diagnostics)).toEqual(['CRB010']);
    expect(merged.diagnostics[0]?.message).toMatch(/merge keys/i);

    const numeric = parse('---\nid: x\ntitle: T\nstart: s\nvars:\n  1: one\n---\n');
    expect(codes(numeric.diagnostics)).toEqual(['CRB010']);
    expect(numeric.diagnostics[0]?.message).toMatch(/keys must be strings/i);
  });

  it('rejects multiple YAML documents', () => {
    const result = parse('---\nid: x\ntitle: T\nstart: s\n...\nid: y\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.data).toBeUndefined();
  });

  it('reports an unterminated frontmatter block', () => {
    const result = parse('---\nid: x\ntitle: T\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(result.diagnostics[0]?.message).toMatch(/closing/i);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.data).toBeUndefined();
    expect(result.body).toBe('');
  });
});

describe('validateStoryConfig', () => {
  it('applies deterministic defaults to a valid config', () => {
    const { config, diagnostics } = validate(VALID_SOURCE);

    expect(diagnostics).toEqual([]);
    expect(config).toEqual({
      id: 'the-lighthouse',
      title: 'The Lighthouse',
      start: 'start',
      version: '0.1.0',
      vars: {
        trust: 2,
        hasKey: false,
        inventory: [],
        note: '',
        meta: { night: true },
      },
      characters: {
        mara: { name: 'Mara', color: '#d8a657' },
      },
      player: {
        presentation: 'vn',
        rewind: 'choices',
        textSpeed: 'fast',
        autoAdvance: true,
        showUnavailableChoices: true,
      },
      build: {
        targets: ['web', 'windows', 'android'],
        appId: 'com.example.lighthouse',
      },
      extensions: 'story/extensions.ts',
    });
  });

  it('exposes the same defaults used for omitted fields', () => {
    expect(DEFAULT_STORY_CONFIG).toMatchObject({
      version: '0.1.0',
      vars: {},
      characters: {},
      player: {
        presentation: 'vn',
        rewind: 'choices',
        textSpeed: 'normal',
        autoAdvance: false,
        showUnavailableChoices: false,
      },
      build: { targets: ['web'] },
    });

    const { config } = validate('---\nid: small\nstart: start\ntitle: Small\n---\n');
    expect(config.version).toBe('0.1.0');
    expect(config.build).toEqual({ targets: ['web'], appId: 'com.crumb.small' });
    expect(config.vars).toEqual({});
    expect(config.characters).toEqual({});

    const partial = validate(
      [
        '---',
        'id: partial',
        'title: Partial',
        'start: start',
        'player:',
        '  textSpeed: slow',
        'build:',
        '  targets: [android]',
        '---',
        '',
      ].join('\n'),
    ).config;
    expect(partial.player).toEqual({
      presentation: 'vn',
      rewind: 'choices',
      textSpeed: 'slow',
      autoAdvance: false,
      showUnavailableChoices: false,
    });
    expect(partial.build).toEqual({
      targets: ['android'],
      appId: 'com.crumb.partial',
    });
  });

  it('reports missing required fields as CRB009', () => {
    const { diagnostics } = validate('---\ntitle: Only a title\n---\n');

    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009']);
    const messages = diagnostics.map((diagnostic) => diagnostic.message).join(' ');
    expect(messages).toMatch(/"id"/);
    expect(messages).toMatch(/"start"/);
    expect(diagnostics.every((diagnostic) => diagnostic.file === FILE)).toBe(true);
  });

  it('requires non-empty string id, title, and start', () => {
    const { diagnostics } = validate('---\nid: 7\ntitle: "   "\nstart: [x]\n---\n');

    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009', 'CRB009']);
    const messages = diagnostics.map((diagnostic) => diagnostic.message).join(' ');
    expect(messages).toMatch(/"id" to be a string/);
    expect(messages).toMatch(/title must not be empty/);
    expect(messages).toMatch(/"start" to be a string/);
  });

  it('reports a missing frontmatter block once', () => {
    const { diagnostics } = validate('# No config here\n');

    expect(codes(diagnostics)).toEqual(['CRB009']);
    expect(diagnostics[0]?.message).toMatch(/missing YAML frontmatter/i);
    expect(diagnostics[0]).toMatchObject({ file: FILE, line: 1, column: 1 });
  });

  it('reports a non-mapping frontmatter root', () => {
    const { diagnostics } = validate('---\n- id\n- title\n---\n');

    expect(codes(diagnostics)).toEqual(['CRB009']);
    expect(diagnostics[0]?.message).toMatch(/mapping/i);
  });

  it('reports unknown keys with suggestions', () => {
    const { diagnostics } = validate(
      '---\nid: x\ntitle: T\nstart: s\ntitel: typo\nplayer:\n  presenation: vn\n---\n',
    );

    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009']);
    expect(diagnostics[0]?.message).toMatch(/Unknown story config key "titel"/);
    expect(diagnostics[0]?.suggestion).toMatch(/title/);
    expect(diagnostics[0]).toMatchObject({ line: 5, column: 1 });
    expect(diagnostics[1]?.message).toMatch(/Unknown player key "presenation"/);
    expect(diagnostics[1]?.suggestion).toMatch(/presentation/);
    expect(diagnostics[1]).toMatchObject({ line: 7, column: 3 });
  });

  it('rejects JS-only fields in Markdown frontmatter', () => {
    const { diagnostics } = validate('---\nid: x\ntitle: T\nstart: s\nscenes:\n  start: []\n---\n');

    expect(codes(diagnostics)).toEqual(['CRB009']);
    expect(diagnostics[0]?.message).toMatch(/only supported in JS stories/i);
  });

  it('reports invalid ids, versions, and app ids', () => {
    const { diagnostics } = validate(
      '---\nid: Bad_ID\ntitle: T\nstart: s\nversion: "1.0"\nbuild:\n  appId: lighthouse\n---\n',
    );

    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009', 'CRB009']);
    const messages = diagnostics.map((diagnostic) => diagnostic.message).join(' ');
    expect(messages).toMatch(/story id/i);
    expect(messages).toMatch(/version/i);
    expect(messages).toMatch(/appId/i);
  });

  it('reports bad enums and types', () => {
    const { diagnostics } = validate(
      [
        '---',
        'id: x',
        'title: T',
        'start: s',
        'player:',
        '  presentation: cinematic',
        '  rewind: always',
        '  textSpeed: warp',
        '  autoAdvance: "yes"',
        'build:',
        '  targets: [web, switch]',
        '---',
        '',
      ].join('\n'),
    );

    const messages = diagnostics.map((diagnostic) => diagnostic.message).join('\n');
    expect(diagnostics).toHaveLength(5);
    expect(diagnostics[0]).toMatchObject({ line: 6, column: 3 });
    expect(diagnostics[4]).toMatchObject({ line: 11, column: 18 });
    expect(messages).toMatch(/player\.presentation/);
    expect(messages).toMatch(/player\.rewind/);
    expect(messages).toMatch(/player\.textSpeed/);
    expect(messages).toMatch(/player\.autoAdvance/);
    expect(messages).toMatch(/switch/);
  });

  it('rejects empty build targets and malformed characters', () => {
    const { diagnostics } = validate(
      [
        '---',
        'id: x',
        'title: T',
        'start: s',
        'characters:',
        '  mara:',
        '    color: red',
        '  ghost:',
        '    name: ""',
        '    age: 3',
        'build:',
        '  targets: []',
        '---',
        '',
      ].join('\n'),
    );

    const messages = diagnostics.map((diagnostic) => diagnostic.message).join('\n');
    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009', 'CRB009', 'CRB009']);
    expect(messages).toMatch(/mara/);
    expect(messages).toMatch(/name/);
    expect(messages).toMatch(/ghost/);
    expect(messages).toMatch(/age/);
    expect(messages).toMatch(/targets/);
  });

  it('infers variable types and rejects non-JSON values', () => {
    const valid = validate(
      [
        '---',
        'id: x',
        'title: T',
        'start: s',
        'vars:',
        '  count: 0',
        '  ratio: 1.5',
        '  flag: true',
        '  nothing: null',
        '  list: [1, two, false]',
        '  nested:',
        '    label: ok',
        '---',
        '',
      ].join('\n'),
    );
    expect(valid.diagnostics).toEqual([]);
    expect(valid.config.vars).toEqual({
      count: 0,
      ratio: 1.5,
      flag: true,
      nothing: null,
      list: [1, 'two', false],
      nested: { label: 'ok' },
    });

    const invalid = validate('---\nid: x\ntitle: T\nstart: s\nvars:\n  bad: .inf\n---\n');
    expect(codes(invalid.diagnostics)).toEqual(['CRB009']);
    expect(invalid.diagnostics[0]?.message).toMatch(/bad/);
    expect(invalid.diagnostics[0]?.message).toMatch(/JSON-compatible/);
  });

  it('keeps prototype-named variables as own data', () => {
    const { config, diagnostics } = validate(
      '---\nid: x\ntitle: T\nstart: s\nvars:\n  __proto__:\n    polluted: true\n---\n',
    );

    expect(diagnostics).toEqual([]);
    expect(Object.getPrototypeOf(config.vars)).toBe(Object.prototype);
    expect(Object.hasOwn(config.vars, '__proto__')).toBe(true);
    expect(config.vars.polluted).toBeUndefined();
  });

  it('rejects non-mapping vars and characters', () => {
    const { diagnostics } = validate(
      '---\nid: x\ntitle: T\nstart: s\nvars: [one]\ncharacters: mara\n---\n',
    );

    expect(codes(diagnostics)).toEqual(['CRB009', 'CRB009']);
    const messages = diagnostics.map((diagnostic) => diagnostic.message).join(' ');
    expect(messages).toMatch(/vars/);
    expect(messages).toMatch(/characters/);
  });

  it('accepts project-relative extensions and rejects unsafe paths', () => {
    expect(
      validate('---\nid: x\ntitle: T\nstart: s\nextensions: story/ext.ts\n---\n').diagnostics,
    ).toEqual([]);

    for (const path of ['../outside.ts', '/absolute.ts', 'https://example.com/ext.ts']) {
      const { diagnostics } = validate(
        `---\nid: x\ntitle: T\nstart: s\nextensions: "${path}"\n---\n`,
      );
      expect(codes(diagnostics)).toEqual(['CRB009']);
      expect(diagnostics[0]?.message).toMatch(/extensions/);
    }
  });

  it('does not cascade schema errors after malformed YAML', () => {
    const { result, diagnostics } = validate('---\nid: [unclosed\n---\n');

    expect(codes(result.diagnostics)).toEqual(['CRB010']);
    expect(diagnostics).toEqual([]);
  });

  it('validates the golden lighthouse entry frontmatter', () => {
    const file = 'fixtures/lighthouse/main.crumb.md';
    const source = readFileSync(
      new URL('../../../fixtures/lighthouse/main.crumb.md', import.meta.url),
      'utf8',
    );
    const { result, config, diagnostics } = validate(source, file);

    expect(result.diagnostics).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(config).toEqual({
      id: 'the-lighthouse',
      title: 'The Lighthouse',
      start: 'start',
      version: '0.1.0',
      vars: {
        trust: 1,
        hasKey: false,
        inventory: [],
        note: '',
      },
      characters: {
        mara: { name: 'Mara', color: '#d8a657' },
      },
      player: {
        presentation: 'vn',
        rewind: 'choices',
        textSpeed: 'normal',
        autoAdvance: false,
        showUnavailableChoices: false,
      },
      build: {
        targets: ['web', 'windows', 'android'],
        appId: 'com.example.lighthouse',
      },
      extensions: 'fixtures/lighthouse/extensions.ts',
    });
    expect(result.lineOffset).toBe(25);
    expect(result.body.startsWith('# The Lighthouse\n')).toBe(true);
    expect(result.locate(['extensions'])).toMatchObject({ file, line: 24, column: 1 });
  });
});
