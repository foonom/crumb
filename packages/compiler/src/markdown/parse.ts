import type { Diagnostic, SourceLocation } from '@crumb/core';

import { parseFrontmatter } from '../frontmatter';

export interface MarkdownParseOptions {
  /** Source file name used in diagnostics and block locations. */
  file?: string;
  /**
   * Number of source lines that appear before the parsed Markdown. This keeps
   * locations pointing at the original file after YAML frontmatter is removed.
   */
  lineOffset?: number;
}

export interface MarkdownBlockBase {
  /** 1-based line in the original source file. */
  line: number;
  /** 1-based column of the block marker. */
  column: number;
  /** Compact location stored on compiled commands and index entries. */
  source: SourceLocation;
  /** Original (comment-stripped) source text for this block. */
  raw: string;
}

export interface MarkdownHeading extends MarkdownBlockBase {
  type: 'heading';
  depth: number;
  text: string;
  /** Explicit `{#id}` override or the slug generated from `text`. */
  id?: string;
  /** Present only when the author supplied `{#id}`. */
  explicitId?: string;
}

export interface MarkdownParagraph extends MarkdownBlockBase {
  type: 'paragraph';
  text: string;
}

export interface MarkdownDirective extends MarkdownBlockBase {
  type: 'directive';
  name: string;
  argument: string;
  invalid?: boolean;
}

export interface MarkdownListItem extends MarkdownBlockBase {
  type: 'listItem';
  marker: string;
  text: string;
  /** Indented directives and prose that belong to this item. */
  blocks: MarkdownBlock[];
}

export interface MarkdownList extends MarkdownBlockBase {
  type: 'list';
  ordered: boolean;
  start?: number;
  items: MarkdownListItem[];
}

export interface MarkdownThematicBreak extends MarkdownBlockBase {
  type: 'thematicBreak';
}

export type MarkdownBlock =
  MarkdownHeading | MarkdownParagraph | MarkdownDirective | MarkdownList | MarkdownThematicBreak;

export interface MarkdownDocument {
  file: string;
  source: string;
  lineOffset: number;
  blocks: MarkdownBlock[];
  diagnostics: Diagnostic[];
}

interface BlockMatch {
  kind: 'heading' | 'paragraph' | 'directive' | 'list' | 'thematicBreak';
  indent: number;
}

const DEFAULT_FILE = '<markdown>';
const HEADING = /^( {0,3})(#{1,6})(?:[ \t]+(.*))?$/;
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const DIRECTIVE = /^ {0,3}::([A-Za-z][A-Za-z0-9_-]*)(?:[ \t]+(.*))?$/;
const DIRECTIVE_LIKE = /^ {0,3}::(.*)$/;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const EXPLICIT_ID = /[ \t]*\{#([^}\s]+)\}[ \t]*$/;

function stripComments(source: string): string {
  let result = '';
  let inComment = false;

  for (let index = 0; index < source.length; index += 1) {
    if (!inComment && source.startsWith('<!--', index)) {
      inComment = true;
      result += '    ';
      index += 3;
      continue;
    }
    if (inComment) {
      if (source.startsWith('-->', index)) {
        inComment = false;
        result += '   ';
        index += 2;
        continue;
      }
      result += source[index] === '\n' ? '\n' : ' ';
      continue;
    }
    result += source[index];
  }

  return result;
}

function splitLines(source: string): string[] {
  return source.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

function isBlank(line: string): boolean {
  return line.trim().length === 0;
}

function leadingSpaces(line: string): number {
  let count = 0;
  for (const character of line) {
    if (character === ' ') {
      count += 1;
    } else if (character === '\t') {
      count += 4;
    } else {
      break;
    }
  }
  return count;
}

function sourceAt(file: string, line: number): SourceLocation {
  return { file, line };
}

function diagnostic(
  code: Diagnostic['code'],
  message: string,
  file: string,
  line: number,
  column: number,
  length: number,
  severity: Diagnostic['severity'] = 'error',
  suggestion?: string,
): Diagnostic {
  return {
    severity,
    code,
    message,
    file,
    line,
    column,
    length,
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function classify(line: string): BlockMatch | undefined {
  if (isBlank(line)) {
    return undefined;
  }
  if (HEADING.test(line)) {
    return { kind: 'heading', indent: leadingSpaces(line) };
  }
  if (THEMATIC_BREAK.test(line)) {
    return { kind: 'thematicBreak', indent: leadingSpaces(line) };
  }
  if (DIRECTIVE.test(line) || DIRECTIVE_LIKE.test(line)) {
    return { kind: 'directive', indent: leadingSpaces(line) };
  }
  if (LIST_ITEM.test(line)) {
    return { kind: 'list', indent: leadingSpaces(line) };
  }
  return { kind: 'paragraph', indent: leadingSpaces(line) };
}

function parseHeading(line: string, file: string, sourceLine: number): MarkdownHeading {
  const match = HEADING.exec(line);
  const indent = match?.[1]?.length ?? 0;
  const depth = match?.[2]?.length ?? 1;
  const rawText = (match?.[3] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim();
  const explicitMatch = EXPLICIT_ID.exec(rawText);
  const text = explicitMatch ? rawText.slice(0, explicitMatch.index).trim() : rawText;
  const explicitId = explicitMatch?.[1];
  const id = explicitId ?? slugifySceneId(text);
  return {
    type: 'heading',
    depth,
    text,
    ...(id.length === 0 ? {} : { id }),
    ...(explicitId === undefined ? {} : { explicitId }),
    line: sourceLine,
    column: indent + 1,
    source: sourceAt(file, sourceLine),
    raw: line,
  };
}

function parseParagraph(
  lines: readonly string[],
  start: number,
  end: number,
  file: string,
  lineOffset: number,
): MarkdownParagraph {
  const sourceLine = lineOffset + start + 1;
  let text = '';
  for (let index = start; index < end; index += 1) {
    const line = lines[index] ?? '';
    const hardBreak = /[ \t]{2,}$/.test(line) || /\\$/.test(line.trimEnd());
    const content = line.trim().replace(/\\$/, '');
    text += content;
    if (index < end - 1) {
      text += hardBreak ? '\n' : ' ';
    }
  }
  return {
    type: 'paragraph',
    text,
    line: sourceLine,
    column: 1,
    source: sourceAt(file, sourceLine),
    raw: lines.slice(start, end).join('\n'),
  };
}

function parseDirective(
  line: string,
  file: string,
  sourceLine: number,
  baseColumn?: number,
): MarkdownDirective {
  const match = DIRECTIVE.exec(line);
  const indent = baseColumn === undefined ? leadingSpaces(line) + 1 : baseColumn;
  if (!match) {
    return {
      type: 'directive',
      name: '',
      argument: line.trim().replace(/^::/, ''),
      invalid: true,
      line: sourceLine,
      column: indent,
      source: sourceAt(file, sourceLine),
      raw: line,
    };
  }
  return {
    type: 'directive',
    name: match[1] ?? '',
    argument: (match[2] ?? '').trim(),
    line: sourceLine,
    column: indent,
    source: sourceAt(file, sourceLine),
    raw: line,
  };
}

interface ParsedList {
  list: MarkdownList;
  next: number;
}

function parseList(
  lines: readonly string[],
  start: number,
  file: string,
  lineOffset: number,
): ParsedList {
  const first = LIST_ITEM.exec(lines[start] ?? '');
  const baseIndent = first?.[1]?.length ?? 0;
  const firstMarker = first?.[2] ?? '-';
  const ordered = /^\d/.test(firstMarker);
  const startNumber = ordered ? Number.parseInt(firstMarker, 10) : undefined;
  const items: MarkdownListItem[] = [];
  let index = start;

  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (isBlank(line)) {
      let lookahead = index + 1;
      while (lookahead < lines.length && isBlank(lines[lookahead] ?? '')) {
        lookahead += 1;
      }
      const next = lines[lookahead] ?? '';
      const nextItem = LIST_ITEM.exec(next);
      if (nextItem) {
        const nextIndent = nextItem[1]?.length ?? 0;
        const nextOrdered = /^\d/.test(nextItem[2] ?? '');
        if (nextIndent === baseIndent && nextOrdered === ordered) {
          index = lookahead;
          continue;
        }
      }
      if (leadingSpaces(next) >= baseIndent + 2) {
        index = lookahead;
        continue;
      }
      break;
    }

    const itemMatch = LIST_ITEM.exec(line);
    if (!itemMatch) {
      break;
    }
    const itemIndent = itemMatch[1]?.length ?? 0;
    const itemOrdered = /^\d/.test(itemMatch[2] ?? '');
    if (itemIndent !== baseIndent || itemOrdered !== ordered) {
      break;
    }

    const itemLine = lineOffset + index + 1;
    const itemColumn = itemIndent + 1;
    let text = (itemMatch[3] ?? '').trim();
    const blocks: MarkdownBlock[] = [];
    index += 1;

    while (index < lines.length) {
      const continuation = lines[index] ?? '';
      if (isBlank(continuation)) {
        let lookahead = index + 1;
        while (lookahead < lines.length && isBlank(lines[lookahead] ?? '')) {
          lookahead += 1;
        }
        if (leadingSpaces(lines[lookahead] ?? '') >= baseIndent + 2) {
          index = lookahead;
          continue;
        }
        break;
      }

      const continuationIndent = leadingSpaces(continuation);
      if (continuationIndent < baseIndent + 2) {
        break;
      }

      const trimmed = continuation.trim();
      const continuationLine = lineOffset + index + 1;
      if (DIRECTIVE.test(trimmed) || DIRECTIVE_LIKE.test(trimmed)) {
        blocks.push(parseDirective(trimmed, file, continuationLine, continuationIndent + 1));
      } else if (LIST_ITEM.test(trimmed)) {
        const nested = parseList([trimmed], 0, file, continuationLine - 1);
        blocks.push(nested.list);
      } else if (text.length === 0) {
        text = trimmed;
      } else {
        text = `${text} ${trimmed}`;
      }
      index += 1;
    }

    items.push({
      type: 'listItem',
      marker: itemMatch[2] ?? '-',
      text,
      blocks,
      line: itemLine,
      column: itemColumn,
      source: sourceAt(file, itemLine),
      raw: line,
    });
  }

  const firstLine = lineOffset + start + 1;
  return {
    list: {
      type: 'list',
      ordered,
      ...(startNumber === undefined || !Number.isFinite(startNumber) ? {} : { start: startNumber }),
      items,
      line: firstLine,
      column: baseIndent + 1,
      source: sourceAt(file, firstLine),
      raw: lines.slice(start, index).join('\n'),
    },
    next: index,
  };
}

/**
 * Parse the narrative Markdown subset into block nodes. The parser is
 * line-oriented on purpose: scene and command locations must stay exact, and
 * the format only needs headings, paragraphs, lists, directives, and rules.
 *
 * Pass `lineOffset` when parsing the body returned by `parseFrontmatter` so
 * block locations refer to the original file.
 */
export function parseMarkdown(
  source: string,
  options: MarkdownParseOptions = {},
): MarkdownDocument {
  const file = options.file ?? DEFAULT_FILE;
  const normalized = source.startsWith('\uFEFF') ? source.slice(1) : source;

  let bodySource = normalized;
  let lineOffset = options.lineOffset;
  let frontmatterDiagnostics: Diagnostic[] = [];

  // A direct call may receive a whole `.crumb.md` entry. Compile paths pass
  // `lineOffset`, which also disambiguates a body that starts with `---`.
  if (lineOffset === undefined && normalized.startsWith('---')) {
    const frontmatter = parseFrontmatter(normalized, { file });
    if (frontmatter.hasFrontmatter) {
      bodySource = frontmatter.body;
      lineOffset = frontmatter.lineOffset;
      frontmatterDiagnostics = frontmatter.diagnostics;
    }
  }
  const offset = lineOffset ?? 0;
  const lines = splitLines(stripComments(bodySource));
  const blocks: MarkdownBlock[] = [];
  const diagnostics: Diagnostic[] = [...frontmatterDiagnostics];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const sourceLine = offset + index + 1;
    const kind = classify(line)?.kind;
    if (kind === undefined) {
      index += 1;
      continue;
    }

    if (kind === 'heading') {
      blocks.push(parseHeading(line, file, sourceLine));
      index += 1;
      continue;
    }

    if (kind === 'thematicBreak') {
      blocks.push({
        type: 'thematicBreak',
        line: sourceLine,
        column: leadingSpaces(line) + 1,
        source: sourceAt(file, sourceLine),
        raw: line,
      });
      index += 1;
      continue;
    }

    if (kind === 'directive') {
      const directive = parseDirective(line, file, sourceLine);
      if (directive.invalid) {
        diagnostics.push(
          diagnostic(
            'CRB008',
            `Invalid directive "${line.trim()}"; expected "::name [argument]".`,
            file,
            sourceLine,
            directive.column,
            line.trim().length,
          ),
        );
      }
      blocks.push(directive);
      index += 1;
      continue;
    }

    if (kind === 'list') {
      const parsed = parseList(lines, index, file, offset);
      blocks.push(parsed.list);
      index = parsed.next;
      continue;
    }

    let end = index + 1;
    while (end < lines.length) {
      const candidate = classify(lines[end] ?? '');
      if (candidate === undefined || candidate.kind !== 'paragraph') {
        break;
      }
      end += 1;
    }
    blocks.push(parseParagraph(lines, index, end, file, offset));
    index = end;
  }

  return { file, source: bodySource, lineOffset: offset, blocks, diagnostics };
}

/**
 * Convert heading text to a stable scene ID: lowercase ASCII words joined by
 * single hyphens. Inline markup and punctuation are removed.
 */
export function slugifySceneId(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[`*_~[\]()]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
