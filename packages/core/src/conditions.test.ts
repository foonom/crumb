import { describe, expect, it, vi } from 'vitest';

import { applySetCommand, evaluateCondition, evaluateExpression } from './conditions';
import type { ExpressionNode, JsonObject, StoryContext } from './types';

function makeContext(
  vars: JsonObject = {},
  options: { visited?: Record<string, number>; seen?: string[] } = {},
): StoryContext {
  const seen = new Set(options.seen ?? []);
  return {
    vars,
    visited: options.visited ?? {},
    random: () => 0.25,
    chance: (probability) => 0.25 < probability,
    seen: (scene) => seen.has(scene),
  };
}

function literal(value: JsonObject[string]): ExpressionNode {
  return { type: 'literal', value };
}

function variable(name: string): ExpressionNode {
  return { type: 'variable', name };
}

describe('expression evaluation', () => {
  it('reads literals and variables', () => {
    const ctx = makeContext({ trust: 2, name: 'Mara', ready: true, nothing: null });
    expect(evaluateExpression(literal('hello'), ctx)).toBe('hello');
    expect(evaluateExpression(variable('trust'), ctx)).toBe(2);
    expect(evaluateExpression(variable('name'), ctx)).toBe('Mara');
    expect(evaluateExpression(variable('ready'), ctx)).toBe(true);
    expect(evaluateExpression(variable('nothing'), ctx)).toBeNull();
  });

  it('evaluates arithmetic with precedence from the AST', () => {
    const ctx = makeContext({ trust: 2 });
    const node: ExpressionNode = {
      type: 'binary',
      operator: '+',
      left: variable('trust'),
      right: {
        type: 'binary',
        operator: '*',
        left: literal(2),
        right: literal(3),
      },
    };
    expect(evaluateExpression(node, ctx)).toBe(8);
  });

  it('concatenates strings and compares values', () => {
    const ctx = makeContext({ name: 'Mara', trust: 2 });
    expect(
      evaluateExpression(
        {
          type: 'binary',
          operator: '+',
          left: literal('Hello, '),
          right: variable('name'),
        },
        ctx,
      ),
    ).toBe('Hello, Mara');
    expect(
      evaluateExpression(
        {
          type: 'binary',
          operator: '>=',
          left: variable('trust'),
          right: literal(2),
        },
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateExpression(
        {
          type: 'binary',
          operator: '==',
          left: variable('name'),
          right: literal('Mara'),
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('short-circuits boolean operators', () => {
    const ctx = makeContext();
    expect(
      evaluateCondition(
        {
          type: 'binary',
          operator: '&&',
          left: literal(false),
          right: variable('missing'),
        },
        ctx,
      ),
    ).toBe(false);
    expect(
      evaluateCondition(
        {
          type: 'binary',
          operator: '||',
          left: literal(true),
          right: variable('missing'),
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('calls length, contains, visited, seen, and chance', () => {
    const ctx = makeContext(
      { inventory: ['key', 'map'], name: 'Mara' },
      { visited: { stairs: 2 }, seen: ['ask'] },
    );
    expect(
      evaluateExpression({ type: 'call', name: 'length', args: [variable('inventory')] }, ctx),
    ).toBe(2);
    expect(
      evaluateExpression(
        {
          type: 'call',
          name: 'contains',
          args: [variable('inventory'), literal('key')],
        },
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateExpression(
        {
          type: 'call',
          name: 'contains',
          args: [variable('name'), literal('Mar')],
        },
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateExpression({ type: 'call', name: 'visited', args: [literal('stairs')] }, ctx),
    ).toBe(2);
    expect(evaluateExpression({ type: 'call', name: 'seen', args: [literal('ask')] }, ctx)).toBe(
      true,
    );
    expect(evaluateExpression({ type: 'call', name: 'chance', args: [literal(0.5)] }, ctx)).toBe(
      true,
    );
  });

  it('fails on undefined variables with CRB003', () => {
    const ctx = makeContext();
    expect(() => evaluateExpression(variable('missing'), ctx)).toThrowError(
      expect.objectContaining({ code: 'CRB003' }),
    );
  });

  it('fails on type errors with CRB004', () => {
    const ctx = makeContext({ trust: 1 });
    expect(() =>
      evaluateExpression(
        {
          type: 'binary',
          operator: '-',
          left: variable('trust'),
          right: literal('one'),
        },
        ctx,
      ),
    ).toThrowError(expect.objectContaining({ code: 'CRB004' }));
    expect(() =>
      evaluateExpression({ type: 'call', name: 'length', args: [literal(3)] }, ctx),
    ).toThrowError(expect.objectContaining({ code: 'CRB004' }));
  });
});

describe('conditions and effects', () => {
  it('evaluates AST, boolean, and function conditions', () => {
    const ctx = makeContext({ trust: 2 });
    expect(evaluateCondition(true, ctx)).toBe(true);
    expect(evaluateCondition((inner) => inner.vars.trust === 2, ctx)).toBe(true);
    expect(
      evaluateCondition(
        {
          type: 'binary',
          operator: '>=',
          left: variable('trust'),
          right: literal(1),
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('assigns and increments variables', () => {
    const ctx = makeContext({ trust: 1, name: 'Mara', inventory: [] });
    applySetCommand({ type: 'set', name: 'trust', op: '+=', value: literal(2) }, ctx);
    expect(ctx.vars.trust).toBe(3);
    applySetCommand({ type: 'set', name: 'name', op: '+=', value: literal('!') }, ctx);
    expect(ctx.vars.name).toBe('Mara!');
    applySetCommand(
      { type: 'set', name: 'inventory', op: '=', value: { type: 'literal', value: ['key'] } },
      ctx,
    );
    expect(ctx.vars.inventory).toEqual(['key']);
  });

  it('runs function effects for assignment', () => {
    const ctx = makeContext({ trust: 1 });
    const effect = vi.fn((inner: StoryContext) => {
      inner.vars.trust = 5;
    });
    applySetCommand({ type: 'set', name: 'trust', op: '=', value: effect }, ctx);
    expect(effect).toHaveBeenCalledOnce();
    expect(ctx.vars.trust).toBe(5);
  });

  it('rejects incrementing a missing variable', () => {
    const ctx = makeContext();
    expect(() =>
      applySetCommand({ type: 'set', name: 'trust', op: '+=', value: literal(1) }, ctx),
    ).toThrowError(expect.objectContaining({ code: 'CRB003' }));
  });
});
