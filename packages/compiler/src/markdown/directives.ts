import type {
  BgCommand,
  Command,
  CustomCommand,
  Diagnostic,
  EndCommand,
  ExpressionNode,
  GotoCommand,
  HideCommand,
  JsonValue,
  MusicCommand,
  RunCommand,
  SetCommand,
  SfxCommand,
  ShowCommand,
  SpritePosition,
  StopMusicCommand,
  WaitCommand,
} from '@crumb/core';

import { parseExpression, parseJsonLiteral } from '../expressions/parser';
import { typeCheckExpression, type VariableTypes } from '../expressions/types';
import type { MarkdownDirective } from './parse';

export interface DirectiveCompilation {
  command?: Command;
  diagnostics: Diagnostic[];
}

const POSITIONS = new Set<SpritePosition>(['left', 'center', 'right']);

function directiveError(
  directive: MarkdownDirective,
  message: string,
  suggestion?: string,
): Diagnostic {
  return {
    severity: 'error',
    code: 'CRB008',
    message,
    file: directive.source.file,
    line: directive.source.line,
    column: directive.column,
    length: Math.max(1, directive.raw.trim().length),
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function expressionDiagnostics(
  text: string,
  directive: MarkdownDirective,
  offset = 0,
  variables?: VariableTypes,
): { node?: ExpressionNode; diagnostics: Diagnostic[] } {
  try {
    const source = {
      file: directive.source.file,
      line: directive.source.line,
      column: directive.column + offset,
    };
    const node = parseExpression(text, source);
    const diagnostics =
      variables === undefined
        ? []
        : typeCheckExpression(node, { types: variables, source, text }).diagnostics;
    return { node, diagnostics };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'diagnostics' in error &&
      Array.isArray((error as { diagnostics?: unknown }).diagnostics)
    ) {
      return {
        diagnostics: (error as { diagnostics: Diagnostic[] }).diagnostics,
      };
    }
    throw error;
  }
}

function tokensOf(argument: string): string[] {
  return argument.trim().length === 0 ? [] : argument.trim().split(/\s+/);
}

function fadeFrom(
  token: string | undefined,
  directive: MarkdownDirective,
  diagnostics: Diagnostic[],
): number | undefined {
  if (token === undefined) {
    return undefined;
  }
  const value = Number(token);
  if (!Number.isFinite(value) || value < 0) {
    diagnostics.push(
      directiveError(directive, `Expected a non-negative fade in milliseconds, got "${token}".`),
    );
    return undefined;
  }
  return value;
}

function requireArgument(
  directive: MarkdownDirective,
  value: string | undefined,
  label: string,
  diagnostics: Diagnostic[],
): value is string {
  if (value === undefined || value.length === 0) {
    diagnostics.push(
      directiveError(directive, `Directive "::${directive.name}" requires ${label}.`),
    );
    return false;
  }
  return true;
}

function compileSet(directive: MarkdownDirective, variables?: VariableTypes): DirectiveCompilation {
  const diagnostics: Diagnostic[] = [];
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*(=|\+=|-=)\s*([\s\S]+)$/.exec(directive.argument);
  if (!match) {
    return {
      diagnostics: [
        directiveError(
          directive,
          'Invalid ::set directive; expected "::set name = value" or "::set name += value".',
        ),
      ],
    };
  }

  const name = match[1] as string;
  const op = match[2] as SetCommand['op'];
  const rawValue = (match[3] as string).trim();
  const literal = parseJsonLiteral(rawValue);
  let value: SetCommand['value'];

  if (literal.ok && literal.value !== undefined) {
    value = literal.value;
  } else {
    const valueOffset = Math.max(directive.raw.lastIndexOf(rawValue), 0);
    const parsed = expressionDiagnostics(rawValue, directive, valueOffset, variables);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.node === undefined) {
      return { diagnostics };
    }
    value = parsed.node;
  }

  return {
    command: { type: 'set', name, op, value, source: directive.source },
    diagnostics,
  };
}

function compileCustom(directive: MarkdownDirective): DirectiveCompilation {
  const match = /^([A-Za-z_][A-Za-z0-9_-]*)(?:\s+([\s\S]+))?$/.exec(directive.argument);
  if (!match) {
    return {
      diagnostics: [
        directiveError(directive, 'Invalid ::custom directive; expected "::custom name { json }".'),
      ],
    };
  }

  const name = match[1] as string;
  const rawProps = match[2]?.trim();
  if (rawProps === undefined || rawProps.length === 0) {
    const command: CustomCommand = { type: 'custom', name, source: directive.source };
    return { command, diagnostics: [] };
  }

  const parsed = parseJsonLiteral(rawProps);
  if (!parsed.ok) {
    return {
      diagnostics: [
        directiveError(
          directive,
          `::custom "${name}" props must be a JSON value, got ${rawProps}.`,
        ),
      ],
    };
  }

  const command: CustomCommand = {
    type: 'custom',
    name,
    props: parsed.value as JsonValue,
    source: directive.source,
  };
  return { command, diagnostics: [] };
}

function compileShow(directive: MarkdownDirective): DirectiveCompilation {
  const diagnostics: Diagnostic[] = [];
  const tokens = tokensOf(directive.argument);
  const character = tokens[0];
  if (!requireArgument(directive, character, 'a character ID', diagnostics)) {
    return { diagnostics };
  }

  let expression: string | undefined;
  let position: SpritePosition = 'center';
  let fade: number | undefined;

  for (const token of tokens.slice(1)) {
    if (POSITIONS.has(token as SpritePosition)) {
      position = token as SpritePosition;
    } else if (/^[0-9]+(?:\.[0-9]+)?$/.test(token)) {
      fade = fadeFrom(token, directive, diagnostics);
    } else if (expression === undefined) {
      expression = token;
    } else {
      diagnostics.push(
        directiveError(directive, `Unexpected token "${token}" in ::show directive.`),
      );
    }
  }

  const command: ShowCommand = {
    type: 'show',
    character,
    position,
    ...(expression === undefined ? {} : { expression }),
    ...(fade === undefined ? {} : { fade }),
    source: directive.source,
  };
  return { command, diagnostics };
}

function compileMusic(directive: MarkdownDirective): DirectiveCompilation {
  const diagnostics: Diagnostic[] = [];
  const tokens = tokensOf(directive.argument);
  const asset = tokens[0];
  if (!requireArgument(directive, asset, 'an asset name', diagnostics)) {
    return { diagnostics };
  }

  let loop = true;
  let fade: number | undefined;
  for (const token of tokens.slice(1)) {
    if (token === 'loop') {
      loop = true;
    } else if (/^[0-9]+(?:\.[0-9]+)?$/.test(token)) {
      fade = fadeFrom(token, directive, diagnostics);
    } else {
      diagnostics.push(
        directiveError(
          directive,
          `Unexpected token "${token}" in ::music directive; expected "loop" or a fade in milliseconds.`,
        ),
      );
    }
  }

  const command: MusicCommand = {
    type: 'music',
    asset,
    loop,
    ...(fade === undefined ? {} : { fade }),
    source: directive.source,
  };
  return { command, diagnostics };
}

export function isStructuralDirective(name: string): boolean {
  return name === 'if' || name === 'else' || name === 'endif';
}

/**
 * Compile one non-structural directive to the same command objects the JS
 * helpers produce. `::if`, `::else`, and `::endif` are handled by the scene
 * compiler because they control a block of commands.
 */
export function compileDirective(
  directive: MarkdownDirective,
  variables?: VariableTypes,
): DirectiveCompilation {
  if (directive.invalid) {
    return {
      diagnostics: [directiveError(directive, 'Invalid directive; expected "::name [argument]".')],
    };
  }

  switch (directive.name) {
    case 'set':
      return compileSet(directive, variables);

    case 'goto': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'a scene ID', diagnostics)) {
        return { diagnostics };
      }
      const command: GotoCommand = {
        type: 'goto',
        to: tokens[0] as string,
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'bg': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'an asset name', diagnostics)) {
        return { diagnostics };
      }
      const fade = fadeFrom(tokens[1], directive, diagnostics);
      const command: BgCommand = {
        type: 'bg',
        asset: tokens[0] as string,
        ...(fade === undefined ? {} : { fade }),
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'music':
      return compileMusic(directive);

    case 'sfx': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'an asset name', diagnostics)) {
        return { diagnostics };
      }
      const command: SfxCommand = {
        type: 'sfx',
        asset: tokens[0] as string,
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'stopMusic': {
      const diagnostics: Diagnostic[] = [];
      const fade = fadeFrom(tokensOf(directive.argument)[0], directive, diagnostics);
      const command: StopMusicCommand = {
        type: 'stopMusic',
        ...(fade === undefined ? {} : { fade }),
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'show':
      return compileShow(directive);

    case 'hide': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'a character ID', diagnostics)) {
        return { diagnostics };
      }
      const fade = fadeFrom(tokens[1], directive, diagnostics);
      const command: HideCommand = {
        type: 'hide',
        character: tokens[0] as string,
        ...(fade === undefined ? {} : { fade }),
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'wait': {
      const diagnostics: Diagnostic[] = [];
      const raw = tokensOf(directive.argument)[0] ?? '';
      const ms = Number(raw);
      if (!Number.isFinite(ms) || ms < 0) {
        return {
          diagnostics: [directiveError(directive, `::wait expects milliseconds, got "${raw}".`)],
        };
      }
      const command: WaitCommand = { type: 'wait', ms, source: directive.source };
      return { command, diagnostics };
    }

    case 'run': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'a handler name', diagnostics)) {
        return { diagnostics };
      }
      const command: RunCommand = {
        type: 'run',
        handler: tokens[0] as string,
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'end': {
      const diagnostics: Diagnostic[] = [];
      const tokens = tokensOf(directive.argument);
      if (!requireArgument(directive, tokens[0], 'an ending ID', diagnostics)) {
        return { diagnostics };
      }
      const command: EndCommand = {
        type: 'end',
        endingId: tokens[0] as string,
        source: directive.source,
      };
      return { command, diagnostics };
    }

    case 'custom':
      return compileCustom(directive);

    case 'if':
    case 'else':
    case 'endif':
      return {
        diagnostics: [
          directiveError(
            directive,
            `::${directive.name} must wrap a block of commands and cannot be compiled on its own.`,
          ),
        ],
      };

    default:
      return {
        diagnostics: [
          directiveError(
            directive,
            `Unknown directive "::${directive.name}".`,
            'Check the directive table in the Crumb format guide.',
          ),
        ],
      };
  }
}

export interface ConditionLocation {
  source: { file: string; line: number };
  column: number;
}

/** Parse a condition expression from a choice item or `::if` directive. */
export function compileCondition(
  text: string,
  location: ConditionLocation,
  offset = 0,
  variables?: VariableTypes,
): { node?: ExpressionNode; diagnostics: Diagnostic[] } {
  const source = {
    file: location.source.file,
    line: location.source.line,
    column: location.column + offset,
  };
  try {
    const node = parseExpression(text, source);
    const diagnostics =
      variables === undefined
        ? []
        : typeCheckExpression(node, { types: variables, source, text }).diagnostics;
    return { node, diagnostics };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'diagnostics' in error &&
      Array.isArray((error as { diagnostics?: unknown }).diagnostics)
    ) {
      return {
        diagnostics: (error as { diagnostics: Diagnostic[] }).diagnostics,
      };
    }
    throw error;
  }
}
