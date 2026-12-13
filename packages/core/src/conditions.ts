import { CrumbRuntimeError, RuntimeCodes } from './errors';
import { jsonEqual, jsonTypeOf, readVariable, writeVariable } from './state';
import type { Condition, ExpressionNode, JsonValue, SetCommand, StoryContext } from './types';

function typeError(message: string, details: Record<string, unknown> = {}): never {
  throw new CrumbRuntimeError(message, RuntimeCodes.typeError, details);
}

function requireBoolean(value: JsonValue, context: string): boolean {
  if (typeof value !== 'boolean') {
    typeError(`${context} expected a boolean but received ${jsonTypeOf(value)}.`, {
      expected: 'boolean',
      actual: jsonTypeOf(value),
    });
  }
  return value;
}

function requireNumber(value: JsonValue, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    typeError(`${context} expected a finite number but received ${jsonTypeOf(value)}.`, {
      expected: 'number',
      actual: jsonTypeOf(value),
    });
  }
  return value;
}

function requireString(value: JsonValue, context: string): string {
  if (typeof value !== 'string') {
    typeError(`${context} expected a string but received ${jsonTypeOf(value)}.`, {
      expected: 'string',
      actual: jsonTypeOf(value),
    });
  }
  return value;
}

function requireArity(name: string, args: JsonValue[], count: number): void {
  if (args.length !== count) {
    typeError(`${name}() expects ${count} argument${count === 1 ? '' : 's'}, got ${args.length}.`, {
      function: name,
      expected: count,
      actual: args.length,
    });
  }
}

export function isExpressionNode(value: unknown): value is ExpressionNode {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const type = (value as { type?: unknown }).type;
  return (
    type === 'literal' ||
    type === 'variable' ||
    type === 'unary' ||
    type === 'binary' ||
    type === 'call'
  );
}

function evaluateCall(
  node: Extract<ExpressionNode, { type: 'call' }>,
  ctx: StoryContext,
): JsonValue {
  const args = node.args.map((arg) => evaluateExpression(arg, ctx));

  switch (node.name) {
    case 'length': {
      requireArity('length', args, 1);
      const value = args[0] as JsonValue;
      if (typeof value === 'string' || Array.isArray(value)) {
        return value.length;
      }
      return typeError(`length() does not accept ${jsonTypeOf(value)}.`, {
        function: 'length',
        actual: jsonTypeOf(value),
      });
    }
    case 'contains': {
      requireArity('contains', args, 2);
      const haystack = args[0] as JsonValue;
      const needle = args[1] as JsonValue;
      if (typeof haystack === 'string') {
        return haystack.includes(requireString(needle, 'contains()'));
      }
      if (Array.isArray(haystack)) {
        return haystack.some((item) => jsonEqual(item, needle));
      }
      return typeError(
        `contains() does not accept ${jsonTypeOf(haystack)} as its first argument.`,
        {
          function: 'contains',
          actual: jsonTypeOf(haystack),
        },
      );
    }
    case 'visited': {
      requireArity('visited', args, 1);
      const scene = requireString(args[0] as JsonValue, 'visited()');
      return ctx.visited[scene] ?? 0;
    }
    case 'seen': {
      requireArity('seen', args, 1);
      const scene = requireString(args[0] as JsonValue, 'seen()');
      return ctx.seen(scene);
    }
    case 'chance': {
      requireArity('chance', args, 1);
      const probability = requireNumber(args[0] as JsonValue, 'chance()');
      if (probability < 0 || probability > 1) {
        return typeError('chance() expects a probability between 0 and 1.', {
          function: 'chance',
          actual: probability,
        });
      }
      return ctx.chance(probability);
    }
  }
}

export function evaluateExpression(node: ExpressionNode, ctx: StoryContext): JsonValue {
  switch (node.type) {
    case 'literal':
      return node.value;
    case 'variable':
      return readVariable(ctx.vars, node.name);
    case 'unary': {
      const value = evaluateExpression(node.operand, ctx);
      if (node.operator === '!') {
        return !requireBoolean(value, 'Unary "!"');
      }
      return -requireNumber(value, 'Unary "-"');
    }
    case 'binary': {
      const left = evaluateExpression(node.left, ctx);
      if (node.operator === '&&') {
        return requireBoolean(left, 'Left side of "&&"')
          ? requireBoolean(evaluateExpression(node.right, ctx), 'Right side of "&&"')
          : false;
      }
      if (node.operator === '||') {
        return requireBoolean(left, 'Left side of "||"')
          ? true
          : requireBoolean(evaluateExpression(node.right, ctx), 'Right side of "||"');
      }

      const right = evaluateExpression(node.right, ctx);
      switch (node.operator) {
        case '+':
          if (typeof left === 'number' && typeof right === 'number') {
            return left + right;
          }
          if (typeof left === 'string' && typeof right === 'string') {
            return left + right;
          }
          return typeError(
            `"+" expects two numbers or two strings, got ${jsonTypeOf(left)} and ${jsonTypeOf(right)}.`,
          );
        case '-':
          return (
            requireNumber(left, 'Left side of "-"') - requireNumber(right, 'Right side of "-"')
          );
        case '*':
          return (
            requireNumber(left, 'Left side of "*"') * requireNumber(right, 'Right side of "*"')
          );
        case '/': {
          const divisor = requireNumber(right, 'Right side of "/"');
          if (divisor === 0) {
            return typeError('Division by zero.');
          }
          return requireNumber(left, 'Left side of "/"') / divisor;
        }
        case '%': {
          const divisor = requireNumber(right, 'Right side of "%"');
          if (divisor === 0) {
            return typeError('Modulo by zero.');
          }
          return requireNumber(left, 'Left side of "%"') % divisor;
        }
        case '==':
          return jsonEqual(left, right);
        case '!=':
          return !jsonEqual(left, right);
        case '<':
        case '<=':
        case '>':
        case '>=': {
          const comparable =
            (typeof left === 'number' && typeof right === 'number') ||
            (typeof left === 'string' && typeof right === 'string');
          if (!comparable) {
            return typeError(
              `"${node.operator}" expects two numbers or two strings, got ${jsonTypeOf(left)} and ${jsonTypeOf(right)}.`,
            );
          }
          switch (node.operator) {
            case '<':
              return left < right;
            case '<=':
              return left <= right;
            case '>':
              return left > right;
            case '>=':
              return left >= right;
          }
          return typeError(`Unsupported comparison "${node.operator}".`);
        }
      }
      return typeError(`Unsupported operator "${node.operator}".`);
    }
    case 'call':
      return evaluateCall(node, ctx);
  }
}

export function evaluateCondition(condition: Condition, ctx: StoryContext): boolean {
  if (typeof condition === 'boolean') {
    return condition;
  }
  if (typeof condition === 'function') {
    const result: unknown = condition(ctx);
    if (typeof result !== 'boolean') {
      typeError(`Condition function returned ${typeof result}; expected boolean.`, {
        expected: 'boolean',
        actual: typeof result,
      });
    }
    return result;
  }
  return requireBoolean(evaluateExpression(condition, ctx), 'Condition');
}

export function applySetCommand(command: SetCommand, ctx: StoryContext): void {
  if (typeof command.value === 'function') {
    if (command.op !== '=') {
      typeError(`Set "${command.op}" cannot use an effect function.`, { variable: command.name });
    }
    command.value(ctx);
    return;
  }

  const value = isExpressionNode(command.value)
    ? evaluateExpression(command.value, ctx)
    : command.value;
  writeVariable(ctx.vars, command.name, value, command.op);
}
