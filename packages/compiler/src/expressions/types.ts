import {
  type Diagnostic,
  type ExpressionNode,
  type JsonObject,
  type JsonValue,
  type SourceLocation,
  suggestName,
} from '@crumb/core';

import { type ExpressionSource, getExpressionOperatorSpan, getExpressionSpan } from './parser';

export type ExpressionType =
  'number' | 'string' | 'boolean' | 'null' | 'array' | 'object' | 'unknown';

export type VariableTypes = Record<string, ExpressionType>;

export interface ExpressionCheckOptions {
  /** Initial variable values; their types are inferred. */
  vars?: JsonObject;
  /** Precomputed variable types, taking precedence over `vars`. */
  types?: VariableTypes;
  /** Source base used for diagnostics. */
  source?: ExpressionSource;
  /** Original expression text, used to point at exact tokens. */
  text?: string;
}

export type ExpressionCheckInput = ExpressionCheckOptions | JsonObject | undefined;

export interface ExpressionCheckResult {
  type: ExpressionType;
  diagnostics: Diagnostic[];
}

interface CheckContext {
  types?: VariableTypes;
  source: ExpressionSource;
  text?: string;
}

function isCheckOptions(value: object): value is ExpressionCheckOptions {
  return 'vars' in value || 'types' in value || 'source' in value || 'text' in value;
}

function normalizeOptions(input: ExpressionCheckInput): ExpressionCheckOptions {
  if (input === undefined) {
    return {};
  }
  if (isCheckOptions(input)) {
    return input;
  }
  return { vars: input };
}

export function inferVariableType(value: JsonValue): ExpressionType {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  switch (typeof value) {
    case 'number':
      return 'number';
    case 'string':
      return 'string';
    case 'boolean':
      return 'boolean';
    case 'object':
      return 'object';
    default:
      return 'unknown';
  }
}

export function inferVariableTypes(vars: JsonObject): VariableTypes {
  const types: VariableTypes = {};
  for (const [name, value] of Object.entries(vars)) {
    types[name] = inferVariableType(value);
  }
  return types;
}

function sourceBase(source: ExpressionSource | undefined): SourceLocation {
  if (source === undefined) {
    return { file: '<expression>', line: 1, column: 1 };
  }
  return typeof source === 'string'
    ? { file: source, line: 1, column: 1 }
    : { file: source.file, line: source.line, column: source.column ?? 1 };
}

function locate(
  span: { start: number; end: number } | undefined,
  context: CheckContext,
): { line: number; column: number; length: number } {
  const base = sourceBase(context.source);
  if (span === undefined || context.text === undefined) {
    return { line: base.line, column: base.column ?? 1, length: 1 };
  }

  let line = base.line;
  let column = base.column ?? 1;
  for (let index = 0; index < Math.min(span.start, context.text.length); index += 1) {
    if (context.text[index] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column, length: Math.max(1, span.end - span.start) };
}

function diagnose(
  code: 'CRB003' | 'CRB004',
  message: string,
  node: ExpressionNode,
  context: CheckContext,
  suggestion?: string,
  operator = false,
): Diagnostic {
  const span = operator
    ? (getExpressionOperatorSpan(node) ?? getExpressionSpan(node))
    : getExpressionSpan(node);
  const location = locate(span, context);
  return {
    severity: 'error',
    code,
    message,
    file: sourceBase(context.source).file,
    ...location,
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function checkNode(
  node: ExpressionNode,
  context: CheckContext,
  diagnostics: Diagnostic[],
): ExpressionType {
  switch (node.type) {
    case 'literal':
      return inferVariableType(node.value);

    case 'variable': {
      if (context.types === undefined) {
        return 'unknown';
      }
      if (!Object.hasOwn(context.types, node.name)) {
        const suggestion = suggestName(node.name, Object.keys(context.types));
        diagnostics.push(
          diagnose(
            'CRB003',
            `Undefined variable "${node.name}". Add it to the story "vars" config.`,
            node,
            context,
            suggestion === undefined ? undefined : `Did you mean "${suggestion}"?`,
          ),
        );
        return 'unknown';
      }
      return context.types[node.name] as ExpressionType;
    }

    case 'unary': {
      const operand = checkNode(node.operand, context, diagnostics);
      if (operand === 'unknown') {
        return 'unknown';
      }
      if (node.operator === '!') {
        if (operand !== 'boolean') {
          diagnostics.push(
            diagnose(
              'CRB004',
              `Unary "!" expects a boolean, got ${operand}.`,
              node,
              context,
              undefined,
              true,
            ),
          );
          return 'unknown';
        }
        return 'boolean';
      }
      if (operand !== 'number') {
        diagnostics.push(
          diagnose(
            'CRB004',
            `Unary "-" expects a number, got ${operand}.`,
            node,
            context,
            undefined,
            true,
          ),
        );
        return 'unknown';
      }
      return 'number';
    }

    case 'binary': {
      const left = checkNode(node.left, context, diagnostics);
      const right = checkNode(node.right, context, diagnostics);
      if (left === 'unknown' || right === 'unknown') {
        return node.operator === '==' || node.operator === '!=' ? 'boolean' : 'unknown';
      }

      switch (node.operator) {
        case '+':
          if (left === 'number' && right === 'number') {
            return 'number';
          }
          if (left === 'string' && right === 'string') {
            return 'string';
          }
          diagnostics.push(
            diagnose(
              'CRB004',
              `Operator "+" expects two numbers or two strings, got ${left} and ${right}.`,
              node,
              context,
              undefined,
              true,
            ),
          );
          return 'unknown';

        case '-':
        case '*':
        case '/':
        case '%':
          if (left !== 'number' || right !== 'number') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `Operator "${node.operator}" expects two numbers, got ${left} and ${right}.`,
                node,
                context,
                undefined,
                true,
              ),
            );
            return 'unknown';
          }
          return 'number';

        case '<':
        case '<=':
        case '>':
        case '>=': {
          const comparable =
            (left === 'number' && right === 'number') || (left === 'string' && right === 'string');
          if (!comparable) {
            diagnostics.push(
              diagnose(
                'CRB004',
                `Operator "${node.operator}" expects two numbers or two strings, got ${left} and ${right}.`,
                node,
                context,
                undefined,
                true,
              ),
            );
            return 'unknown';
          }
          return 'boolean';
        }

        case '==':
        case '!=':
          return 'boolean';

        case '&&':
        case '||':
          if (left !== 'boolean' || right !== 'boolean') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `Operator "${node.operator}" expects two booleans, got ${left} and ${right}.`,
                node,
                context,
                undefined,
                true,
              ),
            );
            return 'unknown';
          }
          return 'boolean';
      }
      return 'unknown';
    }

    case 'call': {
      const args = node.args.map((arg) => checkNode(arg, context, diagnostics));
      const arityError = (count: number): void => {
        diagnostics.push(
          diagnose(
            'CRB004',
            `${node.name}() expects ${count} argument${count === 1 ? '' : 's'}, got ${args.length}.`,
            node,
            context,
          ),
        );
      };

      switch (node.name) {
        case 'length':
          if (args.length !== 1) {
            arityError(1);
            return 'unknown';
          }
          if (args[0] !== 'string' && args[0] !== 'array') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `length() expects a string or array, got ${args[0]}.`,
                node,
                context,
              ),
            );
            return 'unknown';
          }
          return 'number';

        case 'contains':
          if (args.length !== 2) {
            arityError(2);
            return 'unknown';
          }
          if (args[0] === 'string' && args[1] === 'string') {
            return 'boolean';
          }
          if (args[0] === 'array') {
            return 'boolean';
          }
          diagnostics.push(
            diagnose(
              'CRB004',
              `contains() expects a string or array as its first argument, got ${args[0]}.`,
              node,
              context,
            ),
          );
          return 'unknown';

        case 'visited':
          if (args.length !== 1) {
            arityError(1);
            return 'unknown';
          }
          if (args[0] !== 'string') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `visited() expects a scene ID string, got ${args[0]}.`,
                node,
                context,
              ),
            );
            return 'unknown';
          }
          return 'number';

        case 'seen':
          if (args.length !== 1) {
            arityError(1);
            return 'unknown';
          }
          if (args[0] !== 'string') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `seen() expects a scene ID string, got ${args[0]}.`,
                node,
                context,
              ),
            );
            return 'unknown';
          }
          return 'boolean';

        case 'chance': {
          if (args.length !== 1) {
            arityError(1);
            return 'unknown';
          }
          if (args[0] !== 'number') {
            diagnostics.push(
              diagnose(
                'CRB004',
                `chance() expects a number probability, got ${args[0]}.`,
                node,
                context,
              ),
            );
            return 'unknown';
          }
          const argument = node.args[0];
          if (
            argument?.type === 'literal' &&
            typeof argument.value === 'number' &&
            (argument.value < 0 || argument.value > 1)
          ) {
            diagnostics.push(
              diagnose(
                'CRB004',
                `chance() expects a probability between 0 and 1, got ${argument.value}.`,
                argument,
                context,
              ),
            );
          }
          return 'boolean';
        }
      }
    }
  }
}

/**
 * Statically check variable references and expression types against the
 * inferred `vars` schema. Returns the expression type and stable diagnostics.
 */
export function typeCheckExpression(
  node: ExpressionNode,
  input?: ExpressionCheckInput,
): ExpressionCheckResult {
  const options = normalizeOptions(input);
  const types =
    options.types ?? (options.vars === undefined ? undefined : inferVariableTypes(options.vars));
  const context: CheckContext = {
    ...(types === undefined ? {} : { types }),
    source: options.source ?? '<expression>',
    ...(options.text === undefined ? {} : { text: options.text }),
  };
  const diagnostics: Diagnostic[] = [];
  const type = checkNode(node, context, diagnostics);
  return { type, diagnostics };
}

/** Convenience wrapper returning only diagnostics. */
export function checkExpression(node: ExpressionNode, input?: ExpressionCheckInput): Diagnostic[] {
  return typeCheckExpression(node, input).diagnostics;
}

export const validateExpression = checkExpression;
