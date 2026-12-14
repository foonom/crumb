import { readFileSync } from 'node:fs';

import type { Handler } from '@crumb/core';
import { describe, expect, it } from 'vitest';

import expectedIndex from '../../../fixtures/expected/story.index.json';
import { diagnosticsToJson, formatDiagnosticsJson, sortDiagnostics } from './diagnostics';
import { buildStoryIndex, lintStory } from './lint';
import { compileMarkdown, type MarkdownCompilation } from './markdown/scenes';

const FILE = 'story/main.crumb.md';

const FRONTMATTER = `---
id: test-story
title: Test Story
start: start
vars:
  trust: 1
  hasKey: false
  unused: 0
characters:
  mara:
    name: Mara
---
`;

function compile(body: string, frontmatter = FRONTMATTER): MarkdownCompilation {
  return compileMarkdown(`${frontmatter}${body}`, { file: FILE });
}

function lint(
  body: string,
  options: Parameters<typeof lintStory>[1] = {},
  frontmatter = FRONTMATTER,
) {
  return lintStory(compile(body, frontmatter), options);
}

function hasCode(diagnostics: ReturnType<typeof lint>, code: string): boolean {
  return diagnostics.some((diagnostic) => diagnostic.code === code);
}

describe('structural lint', () => {
  it('reports unknown scene targets as CRB001', () => {
    const diagnostics = lint('## start\n- [Go](missing)\n');
    expect(hasCode(diagnostics, 'CRB001')).toBe(true);
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB001')).toMatchObject({
      file: FILE,
      line: 14,
    });
  });

  it('reports duplicate scene IDs as CRB002', () => {
    const diagnostics = lint('## start\n::end one\n\n## start\n::end two\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB002')).toMatchObject({
      file: FILE,
      line: 16,
    });
  });

  it('reports undefined variables as CRB003', () => {
    const diagnostics = lint('## start\n::if missing > 0\n::endif\n::end done\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB003')).toMatchObject({
      file: FILE,
      line: 14,
      column: 6,
    });
  });

  it('reports expression type errors as CRB004', () => {
    const diagnostics = lint('## start\n::if trust + "x" > 0\n::endif\n::end done\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB004')).toMatchObject({
      file: FILE,
      line: 14,
      column: 12,
    });
  });

  it('reports dead-end scenes as CRB005', () => {
    const diagnostics = lint('## start\nNothing happens.\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB005')).toMatchObject({
      file: FILE,
      line: 14,
    });
  });

  it('reports unreachable scenes as CRB006', () => {
    const diagnostics = lint(
      ['## start', '::goto start', '', '## orphan', '::end done', ''].join('\n'),
    );
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB006')).toMatchObject({
      severity: 'warning',
      message: 'Scene "orphan" is unreachable from "start".',
    });
  });

  it('reports missing assets as CRB007', () => {
    const diagnostics = lint('## start\n::bg missing\n::end done\n', {
      availableAssets: ['lighthouse-stairs'],
    });
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB007')).toMatchObject({
      file: FILE,
      line: 14,
      message: 'Missing asset "missing". Add it to the project assets or fix the directive.',
    });
  });

  it('reports invalid directives as CRB008', () => {
    const diagnostics = lint('## start\n::wait soon\n::end done\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB008')).toMatchObject({
      file: FILE,
      line: 14,
    });
  });

  it('reports invalid story config as CRB009', () => {
    const diagnostics = lint(
      '## start\n::end done\n',
      {},
      '---\nid: Bad\ntitle: Test Story\nstart: start\n---\n',
    );
    expect(hasCode(diagnostics, 'CRB009')).toBe(true);
  });

  it('reports malformed frontmatter as CRB010', () => {
    const diagnostics = lint(
      '## start\n::end done\n',
      {},
      '---\nid: test-story\ntitle: [unclosed\nstart: start\n---\n',
    );
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB010')).toMatchObject({
      file: FILE,
      line: 4,
    });
  });

  it('reports unknown handlers and components as CRB011', () => {
    const diagnostics = lint(
      '## start\n::run missingHandler\n::custom missingComponent\n::end done\n',
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === 'CRB011')).toHaveLength(2);
  });

  it('accepts known handlers and components', () => {
    const diagnostics = lint('## start\n::run recordVisit\n::custom inventory\n::end done\n', {
      handlers: { recordVisit: (() => {}) as Handler },
      components: {
        inventory: {
          render: () => ({
            element: {} as HTMLElement,
            destroy: () => {},
          }),
        },
      },
    });
    expect(diagnostics.filter((diagnostic) => diagnostic.code === 'CRB011')).toEqual([]);
  });

  it('warns about direct Math.random and Date.now as CRB012', () => {
    const diagnostics = lint(
      [
        '## start',
        'Calling Math.random() breaks rewind.',
        'Then Date.now().',
        '::end done',
        '',
      ].join('\n'),
    );
    const warnings = diagnostics.filter((diagnostic) => diagnostic.code === 'CRB012');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatchObject({ file: FILE, line: 14, column: 9, length: 11 });
    expect(warnings[1]).toMatchObject({ file: FILE, line: 15, column: 6, length: 8 });
  });

  it('does not scan inline code or HTML comments for CRB012', () => {
    const diagnostics = lint(
      [
        '## start',
        'Use `Math.random()` and `Date.now()` in code examples.',
        '<!-- Math.random() in a comment -->',
        '::end done',
        '',
      ].join('\n'),
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === 'CRB012')).toEqual([]);
  });

  it('warns about declared variables that are never used as CRB015', () => {
    const diagnostics = lint('## start\n::end done\n');
    const unused = diagnostics.filter((diagnostic) => diagnostic.code === 'CRB015');
    expect(unused.map((diagnostic) => diagnostic.message)).toEqual([
      'Variable "trust" is declared but never used.',
      'Variable "hasKey" is declared but never used.',
      'Variable "unused" is declared but never used.',
    ]);
    expect(unused[0]).toMatchObject({ file: FILE, line: 6 });
  });

  it('counts interpolation and set usage when checking unused variables', () => {
    const diagnostics = lint(
      '## start\nTrust is {{ trust }} and {{ hasKey }}.\n::set unused += 1\n::end done\n',
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === 'CRB015')).toEqual([]);
  });

  it('warns when a story has no ending as CRB016', () => {
    const diagnostics = lint('## start\nNothing happens.\n');
    expect(diagnostics.find((diagnostic) => diagnostic.code === 'CRB016')).toMatchObject({
      severity: 'warning',
      file: FILE,
      line: 13,
    });
  });
});

describe('diagnostic reports', () => {
  it('sorts and serializes diagnostics into a stable JSON report', () => {
    const diagnostics = lint('## start\n::wait soon\n::bg missing\n::end done\n', {
      availableAssets: [],
    });
    const report = diagnosticsToJson(diagnostics);

    expect(report.version).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBeGreaterThan(0);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(sortDiagnostics(diagnostics)).toEqual(diagnostics);
    expect(JSON.parse(formatDiagnosticsJson(diagnostics))).toEqual(report);
  });
});

describe('story index', () => {
  it('matches the golden lighthouse index', () => {
    const file = 'fixtures/lighthouse/main.crumb.md';
    const source = readFileSync(
      new URL('../../../fixtures/lighthouse/main.crumb.md', import.meta.url),
      'utf8',
    );
    const compilation = compileMarkdown(source, { file });
    const index = buildStoryIndex(compilation);

    expect(index).toEqual(expectedIndex);
  });
});
