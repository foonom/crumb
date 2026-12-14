import type { Diagnostic, SourceLocation } from '@crumb/core';
import { isAlias, isMap, isNode, isScalar, isSeq, type Node, parseDocument } from 'yaml';

export type FrontmatterPath = readonly (string | number)[];
export type FrontmatterPathInput = FrontmatterPath | string;

export interface ParseFrontmatterOptions {
  /** Source file name used in diagnostics and locations. */
  file?: string;
}

/**
 * Parsed top-level frontmatter block. `lineOffset` is the number of source
 * lines before `body`, so `body` line 1 is source line `lineOffset + 1`.
 */
export interface FrontmatterResult {
  /** YAML data, or undefined when the block is absent or invalid. */
  data: unknown;
  /** Markdown content after the closing delimiter (or the whole source). */
  body: string;
  /** Number of source lines removed from the start of the body. */
  lineOffset: number;
  /** Whether a frontmatter delimiter block was present. */
  hasFrontmatter: boolean;
  /** YAML-level diagnostics (`CRB010`). */
  diagnostics: Diagnostic[];
  /** Locate a config path in the original source. */
  locate(path: FrontmatterPathInput): SourceLocation;
}

interface SourceLine {
  text: string;
  start: number;
  end: number;
}

const BOM = '\uFEFF';
const DEFAULT_FILE = '<frontmatter>';
const STANDARD_TAGS = new Set([
  'tag:yaml.org,2002:str',
  'tag:yaml.org,2002:null',
  'tag:yaml.org,2002:bool',
  'tag:yaml.org,2002:int',
  'tag:yaml.org,2002:float',
  'tag:yaml.org,2002:map',
  'tag:yaml.org,2002:seq',
]);

function splitSourceLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') {
      const end = index + 1;
      const text = source.slice(start, index).replace(/\r$/, '');
      lines.push({ text, start, end });
      start = end;
    }
  }
  const text = source.slice(start).replace(/\r$/, '');
  lines.push({ text, start, end: source.length });
  return lines;
}

function isDelimiter(text: string): boolean {
  return text.replace(/[ \t]+$/, '') === '---';
}

function makeYamlError(message: string, location: SourceLocation): Diagnostic {
  return {
    severity: 'error',
    code: 'CRB010',
    message: `Malformed YAML frontmatter: ${message}`,
    file: location.file,
    line: location.line,
    ...(location.column === undefined ? {} : { column: location.column }),
  };
}

function cleanYamlMessage(message: string): string {
  const firstLine = message.split('\n', 1)[0] ?? message;
  return firstLine.replace(/ at line \d+, column \d+:?$/, '').trim();
}

function sourceNode(node: unknown): Node | undefined {
  return isNode(node) ? node : undefined;
}

export function parseFrontmatter(
  source: string,
  options: ParseFrontmatterOptions = {},
): FrontmatterResult {
  const file = options.file ?? DEFAULT_FILE;
  const normalized = source.startsWith(BOM) ? source.slice(BOM.length) : source;
  const lines = splitSourceLines(normalized);
  const opening = lines[0];

  const noFrontmatter = (): FrontmatterResult => ({
    data: undefined,
    body: normalized,
    lineOffset: 0,
    hasFrontmatter: false,
    diagnostics: [],
    locate: () => ({ file, line: 1, column: 1 }),
  });

  if (!opening || !isDelimiter(opening.text)) {
    return noFrontmatter();
  }

  let closeIndex = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (isDelimiter(lines[index]?.text ?? '')) {
      closeIndex = index;
      break;
    }
  }

  if (closeIndex === -1) {
    return {
      data: undefined,
      body: '',
      lineOffset: lines.length,
      hasFrontmatter: true,
      diagnostics: [
        {
          severity: 'error',
          code: 'CRB010',
          message:
            'Malformed YAML frontmatter: expected a closing "---" line before the Markdown body.',
          file,
          line: 1,
          column: 1,
        },
      ],
      locate: () => ({ file, line: 1, column: 1 }),
    };
  }

  const yamlSource = lines
    .slice(1, closeIndex)
    .map((line) => line.text)
    .join('\n');
  const body = normalized.slice(lines[closeIndex]?.end ?? normalized.length);
  const lineOffset = closeIndex + 1;

  const lineStarts = [0];
  for (let index = 0; index < yamlSource.length; index += 1) {
    if (yamlSource[index] === '\n') {
      lineStarts.push(index + 1);
    }
  }

  function positionAt(offset: number): SourceLocation {
    const clamped = Math.max(0, Math.min(offset, yamlSource.length));
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((lineStarts[middle] as number) <= clamped) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const lineStart = lineStarts[low] as number;
    return { file, line: low + 2, column: clamped - lineStart + 1 };
  }

  const doc = parseDocument(yamlSource, { schema: 'core', uniqueKeys: true });
  const diagnostics: Diagnostic[] = [];

  for (const error of doc.errors) {
    const position = error.linePos?.[0];
    const location =
      position === undefined
        ? positionAt(error.pos?.[0] ?? 0)
        : { file, line: position.line + 1, column: position.col };
    diagnostics.push(makeYamlError(cleanYamlMessage(error.message), location));
  }

  if (doc.errors.length === 0) {
    const inspect = (node: unknown): void => {
      if (isAlias(node)) {
        diagnostics.push(
          makeYamlError(
            'YAML aliases are not allowed in story frontmatter.',
            positionAt(node.range?.[0] ?? 0),
          ),
        );
        return;
      }
      if (!isNode(node)) {
        return;
      }
      if (node.tag !== undefined && !STANDARD_TAGS.has(node.tag)) {
        diagnostics.push(
          makeYamlError(
            `YAML tag "${node.tag}" is not allowed in story frontmatter.`,
            positionAt(node.range?.[0] ?? 0),
          ),
        );
      }
      if (isScalar(node) || isMap(node) || isSeq(node)) {
        if (node.anchor !== undefined) {
          diagnostics.push(
            makeYamlError(
              'YAML anchors are not allowed in story frontmatter.',
              positionAt(node.range?.[0] ?? 0),
            ),
          );
        }
      }
      if (isScalar(node) && (node.type === 'BLOCK_FOLDED' || node.type === 'BLOCK_LITERAL')) {
        diagnostics.push(
          makeYamlError(
            'YAML block scalars (| and >) are not allowed in story frontmatter.',
            positionAt(node.range?.[0] ?? 0),
          ),
        );
      }
      if (isMap(node)) {
        for (const pair of node.items) {
          if (!isScalar(pair.key) || typeof pair.key.value !== 'string') {
            diagnostics.push(
              makeYamlError(
                'YAML mapping keys must be strings.',
                positionAt(sourceNode(pair.key)?.range?.[0] ?? 0),
              ),
            );
          } else if (pair.key.value === '<<') {
            diagnostics.push(
              makeYamlError(
                'YAML merge keys (<<) are not allowed in story frontmatter.',
                positionAt(pair.key.range?.[0] ?? 0),
              ),
            );
          }
          inspect(pair.key);
          inspect(pair.value);
        }
      } else if (isSeq(node)) {
        for (const item of node.items) {
          inspect(item);
        }
      }
    };
    inspect(doc.contents);
  }

  let data: unknown;
  if (diagnostics.length === 0) {
    try {
      data = doc.toJS();
    } catch (error) {
      diagnostics.push(
        makeYamlError(
          error instanceof Error ? error.message : 'Unable to read YAML data.',
          positionAt(0),
        ),
      );
    }
  }

  function locate(path: FrontmatterPathInput): SourceLocation {
    const segments: FrontmatterPath = typeof path === 'string' ? path.split('.') : path;
    let current = sourceNode(doc.contents);
    let located = current;
    for (const segment of segments) {
      if (current === undefined) {
        break;
      }
      if (isMap(current) && typeof segment === 'string') {
        const pair = current.items.find((item) => isScalar(item.key) && item.key.value === segment);
        if (!pair) {
          break;
        }
        located = sourceNode(pair.key) ?? located;
        current = sourceNode(pair.value);
      } else if (isSeq(current) && typeof segment === 'number') {
        const item = sourceNode(current.items[segment]);
        if (!item) {
          break;
        }
        located = item;
        current = item;
      } else {
        break;
      }
    }
    return located ? positionAt(located.range?.[0] ?? 0) : positionAt(0);
  }

  return {
    data,
    body,
    lineOffset,
    hasFrontmatter: true,
    diagnostics,
    locate,
  };
}
