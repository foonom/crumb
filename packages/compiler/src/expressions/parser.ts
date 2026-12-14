import type {
  BinaryOperator,
  Diagnostic,
  ExpressionFunction,
  ExpressionNode,
  JsonValue,
  SourceLocation,
  UnaryOperator,
} from '@crumb/core';

export type ExpressionSource = SourceLocation | string;

export interface ExpressionParseIssue {
  message: string;
  line: number;
  column: number;
  length: number;
  code: 'CRB004';
}

/** Thrown by `parseExpression`; carries a ready-to-report diagnostic. */
export class ExpressionParseError extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(message: string, diagnostics: Diagnostic[]) {
    super(message);
    this.name = 'ExpressionParseError';
    this.diagnostics = diagnostics;
  }
}

export interface ExpressionParseResult {
  node?: ExpressionNode;
  diagnostics: Diagnostic[];
}

type TokenType = 'number' | 'string' | 'identifier' | 'operator' | 'eof' | 'invalid';

interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

const OPERATORS = [
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '!',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '%',
  '(',
  ')',
  ',',
] as const;

const FUNCTIONS = new Set<ExpressionFunction>(['length', 'contains', 'visited', 'seen', 'chance']);

const PRECEDENCE: Partial<Record<BinaryOperator, number>> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};

function baseLocation(source: ExpressionSource): SourceLocation {
  return typeof source === 'string'
    ? { file: source, line: 1, column: 1 }
    : { file: source.file, line: source.line, column: source.column ?? 1 };
}

function offsetLocation(
  text: string,
  offset: number,
  source: ExpressionSource,
): { line: number; column: number } {
  const base = baseLocation(source);
  let line = base.line;
  let column = base.column ?? 1;
  for (let index = 0; index < Math.min(offset, text.length); index += 1) {
    if (text[index] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

export interface ExpressionSpan {
  start: number;
  end: number;
}

const NODE_SPANS = new WeakMap<ExpressionNode, ExpressionSpan>();
const OPERATOR_SPANS = new WeakMap<ExpressionNode, ExpressionSpan>();
const NODE_TEXT = new WeakMap<ExpressionNode, string>();

function locateNode<T extends ExpressionNode>(node: T, start: number, end: number): T {
  NODE_SPANS.set(node, { start, end });
  return node;
}

/** Source offsets for an AST node produced by this parser, when available. */
export function getExpressionSpan(node: ExpressionNode): ExpressionSpan | undefined {
  return NODE_SPANS.get(node);
}

/** Source offsets for the operator of a unary or binary node. */
export function getExpressionOperatorSpan(node: ExpressionNode): ExpressionSpan | undefined {
  return OPERATOR_SPANS.get(node);
}

/** Original expression text for a root node produced by the parser. */
export function getExpressionText(node: ExpressionNode): string | undefined {
  return NODE_TEXT.get(node);
}

function expressionDiagnostic(
  text: string,
  start: number,
  end: number,
  message: string,
  source: ExpressionSource,
): Diagnostic {
  const location = offsetLocation(text, start, source);
  return {
    severity: 'error',
    code: 'CRB004',
    message,
    file: baseLocation(source).file,
    line: location.line,
    column: location.column,
    length: Math.max(1, end - start),
  };
}

function decodeString(raw: string): string {
  const quote = raw[0];
  if (quote === '"') {
    return JSON.parse(raw) as string;
  }
  let value = '';
  for (let index = 1; index < raw.length - 1; index += 1) {
    const character = raw[index] as string;
    if (character !== '\\') {
      value += character;
      continue;
    }
    const escaped = raw[index + 1] as string;
    index += 1;
    switch (escaped) {
      case 'n':
        value += '\n';
        break;
      case 'r':
        value += '\r';
        break;
      case 't':
        value += '\t';
        break;
      case '\\':
        value += '\\';
        break;
      case "'":
        value += "'";
        break;
      case '"':
        value += '"';
        break;
      default:
        value += escaped;
        break;
    }
  }
  return value;
}

function tokenize(text: string): { tokens: Token[]; issue?: ExpressionParseIssue } {
  const tokens: Token[] = [];
  let index = 0;

  while (index < text.length) {
    const character = text[index] as string;
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }

    if (character === '"' || character === "'") {
      const quote = character;
      const start = index;
      index += 1;
      let closed = false;
      while (index < text.length) {
        const current = text[index] as string;
        if (current === '\\') {
          index += 2;
          continue;
        }
        if (current === quote) {
          index += 1;
          closed = true;
          break;
        }
        index += 1;
      }
      if (!closed) {
        return {
          tokens,
          issue: {
            message: 'Unterminated string literal.',
            line: 1,
            column: start + 1,
            length: Math.max(1, text.length - start),
            code: 'CRB004',
          },
        };
      }
      tokens.push({ type: 'string', value: text.slice(start, index), start, end: index });
      continue;
    }

    if (/[0-9]/.test(character)) {
      const start = index;
      while (index < text.length && /[0-9]/.test(text[index] as string)) {
        index += 1;
      }
      if (text[index] === '.' && /[0-9]/.test(text[index + 1] ?? '')) {
        index += 1;
        while (index < text.length && /[0-9]/.test(text[index] as string)) {
          index += 1;
        }
      }
      if (/[eE]/.test(text[index] ?? '')) {
        const exponent = index;
        index += 1;
        if (/[+-]/.test(text[index] ?? '')) {
          index += 1;
        }
        const digits = index;
        while (index < text.length && /[0-9]/.test(text[index] as string)) {
          index += 1;
        }
        if (digits === index) {
          index = exponent;
        }
      }
      tokens.push({ type: 'number', value: text.slice(start, index), start, end: index });
      continue;
    }

    if (/[A-Za-z_]/.test(character)) {
      const start = index;
      index += 1;
      while (index < text.length && /[A-Za-z0-9_]/.test(text[index] as string)) {
        index += 1;
      }
      tokens.push({ type: 'identifier', value: text.slice(start, index), start, end: index });
      continue;
    }

    let operator: string | undefined;
    for (const candidate of OPERATORS) {
      if (text.startsWith(candidate, index)) {
        if (operator === undefined || candidate.length > operator.length) {
          operator = candidate;
        }
      }
    }
    if (operator !== undefined) {
      tokens.push({
        type: 'operator',
        value: operator,
        start: index,
        end: index + operator.length,
      });
      index += operator.length;
      continue;
    }

    return {
      tokens,
      issue: {
        message: `Unexpected character "${character}" in expression.`,
        line: 1,
        column: index + 1,
        length: 1,
        code: 'CRB004',
      },
    };
  }

  tokens.push({ type: 'eof', value: '', start: text.length, end: text.length });
  return { tokens };
}

class Parser {
  private index = 0;

  constructor(
    private readonly text: string,
    private readonly tokens: readonly Token[],
    private readonly source: ExpressionSource,
  ) {}

  private current(): Token {
    return this.tokens[this.index] as Token;
  }

  private fail(message: string, token: Token = this.current()): never {
    throw new ExpressionParseError(message, [
      expressionDiagnostic(this.text, token.start, token.end, message, this.source),
    ]);
  }

  private consume(): Token {
    const token = this.current();
    this.index += 1;
    return token;
  }

  parse(): ExpressionNode {
    if (this.current().type === 'eof') {
      this.fail('Expected an expression.');
    }
    const node = this.parseBinary(1);
    if (this.current().type !== 'eof') {
      this.fail(`Unexpected token "${this.current().value}".`);
    }
    return node;
  }

  private parseBinary(minimumPrecedence: number): ExpressionNode {
    let left = this.parseUnary();

    while (true) {
      const token = this.current();
      if (token.type !== 'operator') {
        break;
      }
      const operator = token.value as BinaryOperator;
      const precedence = PRECEDENCE[operator];
      if (precedence === undefined || precedence < minimumPrecedence) {
        break;
      }
      this.consume();
      const right = this.parseBinary(precedence + 1);
      const start = getExpressionSpan(left)?.start ?? token.start;
      const end = getExpressionSpan(right)?.end ?? token.end;
      const binary = locateNode({ type: 'binary', operator, left, right }, start, end);
      OPERATOR_SPANS.set(binary, { start: token.start, end: token.end });
      left = binary;
    }

    return left;
  }

  private parseUnary(): ExpressionNode {
    const token = this.current();
    if (token.type === 'operator' && (token.value === '!' || token.value === '-')) {
      this.consume();
      const operand = this.parseUnary();
      const node = locateNode(
        {
          type: 'unary',
          operator: token.value as UnaryOperator,
          operand,
        },
        token.start,
        getExpressionSpan(operand)?.end ?? token.end,
      );
      OPERATOR_SPANS.set(node, { start: token.start, end: token.end });
      return node;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExpressionNode {
    const token = this.current();
    if (token.type === 'number') {
      this.consume();
      const value = Number(token.value);
      if (!Number.isFinite(value)) {
        this.fail(`Invalid number "${token.value}".`, token);
      }
      return locateNode({ type: 'literal', value }, token.start, token.end);
    }

    if (token.type === 'string') {
      this.consume();
      try {
        return locateNode(
          { type: 'literal', value: decodeString(token.value) },
          token.start,
          token.end,
        );
      } catch {
        this.fail('Invalid string escape sequence.', token);
      }
    }

    if (token.type === 'identifier') {
      this.consume();
      if (token.value === 'true') {
        return locateNode({ type: 'literal', value: true }, token.start, token.end);
      }
      if (token.value === 'false') {
        return locateNode({ type: 'literal', value: false }, token.start, token.end);
      }
      if (token.value === 'null') {
        return locateNode({ type: 'literal', value: null }, token.start, token.end);
      }
      if (this.current().type === 'operator' && this.current().value === '(') {
        if (!FUNCTIONS.has(token.value as ExpressionFunction)) {
          this.fail(
            `Unknown function "${token.value}()"; available functions are length, contains, visited, seen, and chance.`,
            token,
          );
        }
        this.consume();
        const args: ExpressionNode[] = [];
        if (!(this.current().type === 'operator' && this.current().value === ')')) {
          while (true) {
            args.push(this.parseBinary(1));
            if (this.current().type === 'operator' && this.current().value === ',') {
              this.consume();
              continue;
            }
            break;
          }
        }
        if (!(this.current().type === 'operator' && this.current().value === ')')) {
          this.fail('Expected ")" to close the function call.');
        }
        const close = this.consume();
        return locateNode(
          { type: 'call', name: token.value as ExpressionFunction, args },
          token.start,
          close.end,
        );
      }
      return locateNode({ type: 'variable', name: token.value }, token.start, token.end);
    }

    if (token.type === 'operator' && token.value === '(') {
      const open = this.consume();
      const node = this.parseBinary(1);
      if (!(this.current().type === 'operator' && this.current().value === ')')) {
        this.fail('Expected ")" to close the expression.');
      }
      const close = this.consume();
      return locateNode(node, open.start, close.end);
    }

    if (token.type === 'eof') {
      this.fail('Expected an expression.');
    }
    this.fail(`Unexpected token "${token.value}".`);
  }
}

/**
 * Parse a Markdown expression to the shared `ExpressionNode` AST.
 *
 * Throws `ExpressionParseError` on syntax errors; use `tryParseExpression`
 * when the caller wants diagnostics instead.
 */
export function parseExpression(
  text: string,
  source: ExpressionSource = '<expression>',
): ExpressionNode {
  const result = tryParseExpression(text, source);
  if (result.node === undefined) {
    const first = result.diagnostics[0];
    throw new ExpressionParseError(first?.message ?? 'Invalid expression.', result.diagnostics);
  }
  return result.node;
}

/** Parse an expression and return either the AST or a source-located CRB004. */
export function tryParseExpression(
  text: string,
  source: ExpressionSource = '<expression>',
): ExpressionParseResult {
  const tokenized = tokenize(text);
  if (tokenized.issue) {
    const location = offsetLocation(text, tokenized.issue.column - 1, source);
    return {
      diagnostics: [
        {
          severity: 'error',
          code: tokenized.issue.code,
          message: tokenized.issue.message,
          file: baseLocation(source).file,
          line: location.line,
          column: location.column,
          length: tokenized.issue.length,
        },
      ],
    };
  }

  try {
    const parser = new Parser(text, tokenized.tokens, source);
    const node = parser.parse();
    NODE_TEXT.set(node, text);
    return { node, diagnostics: [] };
  } catch (error) {
    if (error instanceof ExpressionParseError) {
      return { diagnostics: error.diagnostics };
    }
    throw error;
  }
}

/** Convenience for literal JSON values used by `::set` and `::custom`. */
export function parseJsonLiteral(text: string): { value?: JsonValue; ok: boolean } {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: false };
  }
  try {
    return { value: JSON.parse(trimmed) as JsonValue, ok: true };
  } catch {
    return { ok: false };
  }
}
