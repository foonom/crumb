import { createRng, evaluateExpression as evaluateCoreExpression } from '@crumb/core';
import { describe, expect, it } from 'vitest';

import { evaluateCondition, evaluateExpression } from './evaluate';
import { ExpressionParseError, parseExpression, tryParseExpression } from './parser';
import { typeCheckExpression } from './types';

function value(text: string, vars: Record<string, unknown> = {}): unknown {
  return evaluateExpression(parseExpression(text), { vars });
}

function codes(text: string, vars: Record<string, unknown> = {}): string[] {
  const result = typeCheckExpression(parseExpression(text), { vars });
  return result.diagnostics.map((diagnostic) => diagnostic.code);
}

describe('expression parser', () => {
  it('uses arithmetic precedence and parentheses', () => {
    expect(value('1 + 2 * 3')).toBe(7);
    expect(value('(1 + 2) * 3')).toBe(9);
    expect(value('10 - 4 / 2')).toBe(8);
    expect(value('7 % 4')).toBe(3);
    expect(value('-4 + 1')).toBe(-3);
  });

  it('evaluates booleans, comparisons, and short-circuiting', () => {
    expect(value('1 < 2 && 3 >= 3')).toBe(true);
    expect(value('false || true')).toBe(true);
    expect(value('!false')).toBe(true);
    expect(value('null == null')).toBe(true);
    expect(value('"a" != "b"')).toBe(true);
    expect(value('false && missing')).toBe(false);
    expect(value('true || missing')).toBe(true);
  });

  it('concatenates strings and compares strings', () => {
    expect(value('"Mara" + " " + "Vale"')).toBe('Mara Vale');
    expect(value('"a" < "b"')).toBe(true);
  });

  it('resolves variables and the built-in functions', () => {
    const vars = {
      trust: 2,
      name: 'Mara',
      ready: true,
      inventory: ['key', 'lamp'],
    };
    const state = {
      vars,
      visited: { start: 1, stairs: 2 },
      seen: (scene: string) => scene === 'start',
    };
    const evaluate = (text: string): unknown => evaluateExpression(parseExpression(text), state);

    expect(evaluate('trust >= 1 && ready')).toBe(true);
    expect(evaluate('name + "!"')).toBe('Mara!');
    expect(evaluate('length(inventory)')).toBe(2);
    expect(evaluate('contains(inventory, "key")')).toBe(true);
    expect(evaluate('contains(name, "ar")')).toBe(true);
    expect(evaluate('visited("stairs")')).toBe(2);
    expect(evaluate('seen("start")')).toBe(true);
    expect(evaluate('seen("stairs")')).toBe(false);
  });

  it('parses nested function calls and literals', () => {
    expect(value('length("abc") + 1')).toBe(4);
    expect(value('contains("crumb", "rum") && true')).toBe(true);
    expect(value('null')).toBeNull();
  });

  it('rejects property access and arbitrary calls', () => {
    expect(() => parseExpression('trust.value')).toThrowError(ExpressionParseError);
    expect(() => parseExpression('now()')).toThrowError(/Unknown function "now\(\)"/);
    expect(() => parseExpression('length(1, 2)')).not.toThrow();
  });

  it('reports syntax errors with source locations', () => {
    const result = tryParseExpression('trust =', {
      file: 'story/main.crumb.md',
      line: 7,
      column: 4,
    });

    expect(result.node).toBeUndefined();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: 'CRB004',
      file: 'story/main.crumb.md',
      line: 7,
      column: 10,
      length: 1,
    });
    expect(result.diagnostics[0]?.message).toMatch(/Unexpected character "="/);
  });
});

describe('expression type checks', () => {
  const vars = {
    trust: 1,
    name: 'Mara',
    ready: true,
    inventory: ['key'],
    note: '',
  };

  it('accepts well-typed expressions', () => {
    expect(codes('trust >= 1 && ready', vars)).toEqual([]);
    expect(codes('name + "!"', vars)).toEqual([]);
    expect(codes('length(inventory) > 0', vars)).toEqual([]);
    expect(codes('contains(name, "a")', vars)).toEqual([]);
    expect(codes('visited("start") >= 1', vars)).toEqual([]);
    expect(codes('seen("start") || chance(0.5)', vars)).toEqual([]);
  });

  it('reports undefined variables with a suggestion at the exact token', () => {
    const result = typeCheckExpression(parseExpression('trsut > 1'), {
      vars,
      source: { file: 'story/main.crumb.md', line: 12, column: 6 },
      text: 'trsut > 1',
    });

    expect(result.type).toBe('unknown');
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: 'CRB003',
      file: 'story/main.crumb.md',
      line: 12,
      column: 6,
      length: 5,
      suggestion: 'Did you mean "trust"?',
    });
  });

  it('reports operator type errors at the operator token', () => {
    const result = typeCheckExpression(parseExpression('trust + "x"'), {
      vars,
      source: { file: 'story/main.crumb.md', line: 3, column: 1 },
      text: 'trust + "x"',
    });

    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: 'CRB004',
      line: 3,
      column: 7,
      length: 1,
    });
    expect(result.diagnostics[0]?.message).toMatch(/"\+" expects two numbers or two strings/);
  });

  it('checks function arity and argument types', () => {
    expect(codes('length(1, 2)', vars)).toEqual(['CRB004']);
    expect(codes('length(trust)', vars)).toEqual(['CRB004']);
    expect(codes('contains(trust, "x")', vars)).toEqual(['CRB004']);
    expect(codes('visited(1)', vars)).toEqual(['CRB004']);
    expect(codes('chance(2)', vars)).toEqual(['CRB004']);
  });

  it('accepts conditions that reference known variables', () => {
    const result = typeCheckExpression(parseExpression('ready && trust > 0'), { vars });
    expect(result.type).toBe('boolean');
    expect(result.diagnostics).toEqual([]);
  });
});

describe('expression evaluation', () => {
  it('uses the supplied seeded RNG for chance()', () => {
    const compilerRng = createRng(42);
    const runtimeRng = createRng(42);
    const node = parseExpression('chance(0.5)');

    expect(evaluateExpression(node, { vars: {}, rng: compilerRng })).toBe(runtimeRng.chance(0.5));
    expect(compilerRng.counter).toBe(1);
    expect(compilerRng.seed).toBe(42);
  });

  it('evaluates conditions through the same semantics as the runtime', () => {
    const vars = { trust: 2 };
    const node = parseExpression('trust >= 1 && chance(1)');
    const context = { vars, visited: {}, random: () => 0, chance: () => true, seen: () => false };

    expect(evaluateExpression(node, context)).toBe(evaluateCoreExpression(node, context));
    expect(evaluateCondition(node, context)).toBe(true);
  });
});
