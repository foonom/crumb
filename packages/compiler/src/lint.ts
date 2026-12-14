import {
  type Command,
  type ComponentDef,
  type Condition,
  type Diagnostic,
  type ExpressionNode,
  type Handler,
  type SourceLocation,
  type StoryDefinition,
  type StoryIndex,
  type StoryIndexCommand,
  type StoryIndexScene,
  validateStory,
} from '@crumb/core';

import {
  dedupeDiagnostics,
  errorDiagnostic,
  sortDiagnostics,
  warningDiagnostic,
} from './diagnostics';
import { getExpressionText } from './expressions/parser';
import type { MarkdownCompilation } from './markdown/scenes';

export interface LintOptions {
  /** Asset names that exist in the project. Omit to skip CRB007. */
  availableAssets?: Iterable<string>;
  /** Extensions loaded from the frontmatter `extensions` module. */
  handlers?: Record<string, Handler>;
  components?: Record<string, ComponentDef>;
  /** Override the source scanned for CRB012; defaults to the compilation source. */
  source?: string;
}

function walkCommands(commands: readonly Command[], visit: (command: Command) => void): void {
  for (const command of commands) {
    visit(command);
    if (command.type === 'if') {
      walkCommands(command.consequent, visit);
      if (command.alternate) {
        walkCommands(command.alternate, visit);
      }
    } else if (command.type === 'choice') {
      for (const option of command.options) {
        if (option.do) {
          walkCommands(option.do, visit);
        }
      }
    }
  }
}

function isExpressionNodeValue(value: unknown): value is ExpressionNode {
  return typeof value === 'object' && value !== null;
}

function collectExpressionVariables(node: ExpressionNode, variables: Set<string>): void {
  switch (node.type) {
    case 'variable':
      variables.add(node.name);
      return;
    case 'unary':
      collectExpressionVariables(node.operand, variables);
      return;
    case 'binary':
      collectExpressionVariables(node.left, variables);
      collectExpressionVariables(node.right, variables);
      return;
    case 'call':
      for (const argument of node.args) {
        collectExpressionVariables(argument, variables);
      }
      return;
    case 'literal':
      return;
  }
}

function collectInterpolationVariables(text: string, variables: Set<string>): void {
  const pattern = /\{\{([\s\S]*?)\}\}/g;
  for (const match of text.matchAll(pattern)) {
    const expression = match[1]?.trim() ?? '';
    if (expression.length === 0) {
      continue;
    }
    // Interpolations are expressions; only plain variable references matter
    // for the unused-variable check.
    for (const identifier of expression.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
      const name = identifier[0];
      if (
        name !== 'true' &&
        name !== 'false' &&
        name !== 'null' &&
        name !== 'length' &&
        name !== 'contains' &&
        name !== 'visited' &&
        name !== 'seen' &&
        name !== 'chance'
      ) {
        variables.add(name);
      }
    }
  }
}

function collectUsedVariables(commands: readonly Command[]): Set<string> {
  const variables = new Set<string>();
  walkCommands(commands, (command) => {
    switch (command.type) {
      case 'set':
        variables.add(command.name);
        if (typeof command.value === 'object' && command.value !== null) {
          collectExpressionVariables(command.value as ExpressionNode, variables);
        }
        return;
      case 'if':
        if (isExpressionNodeValue(command.condition)) {
          collectExpressionVariables(command.condition, variables);
        }
        return;
      case 'choice':
        for (const option of command.options) {
          collectInterpolationVariables(option.text, variables);
          if (isExpressionNodeValue(option.when)) {
            collectExpressionVariables(option.when, variables);
          }
        }
        return;
      case 'narrate':
      case 'say':
        collectInterpolationVariables(command.text, variables);
        return;
      default:
        return;
    }
  });
  return variables;
}

function firstAssetSources(commands: readonly Command[]): Map<string, SourceLocation> {
  const assets = new Map<string, SourceLocation>();
  walkCommands(commands, (command) => {
    if (
      (command.type === 'bg' || command.type === 'music' || command.type === 'sfx') &&
      command.source !== undefined &&
      !assets.has(command.asset)
    ) {
      assets.set(command.asset, command.source);
    }
  });
  return assets;
}

function hasEnding(commands: readonly Command[]): boolean {
  let found = false;
  walkCommands(commands, (command) => {
    if (command.type === 'end') {
      found = true;
    }
  });
  return found;
}

function maskIgnoredSource(source: string): string {
  let result = '';
  let index = 0;
  let inComment = false;
  let inCode = false;
  while (index < source.length) {
    if (inComment) {
      if (source.startsWith('-->', index)) {
        result += '   ';
        index += 3;
        inComment = false;
        continue;
      }
      const character = source[index] as string;
      result += character === '\n' ? '\n' : ' ';
      index += 1;
      continue;
    }
    if (inCode) {
      if (source[index] === '`') {
        result += ' ';
        index += 1;
        inCode = false;
        continue;
      }
      const character = source[index] as string;
      result += character === '\n' ? '\n' : ' ';
      index += 1;
      continue;
    }
    if (source.startsWith('<!--', index)) {
      result += '    ';
      index += 4;
      inComment = true;
      continue;
    }
    if (source[index] === '`') {
      result += ' ';
      index += 1;
      inCode = true;
      continue;
    }
    result += source[index] as string;
    index += 1;
  }
  return result;
}

function offsetToLocation(source: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let index = 0; index < offset && index < source.length; index += 1) {
    if (source[index] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function nondeterminismDiagnostics(source: string, file: string): Diagnostic[] {
  const masked = maskIgnoredSource(source);
  const diagnostics: Diagnostic[] = [];
  for (const match of masked.matchAll(/\b(Math\.random|Date\.now)\b/g)) {
    const offset = match.index ?? 0;
    const location = offsetToLocation(masked, offset);
    diagnostics.push(
      warningDiagnostic(
        'CRB012',
        `Avoid ${match[0]} in story source; use the seeded ctx.random()/ctx.chance() helpers for deterministic tests and rewind.`,
        {
          file,
          line: location.line,
          column: location.column,
          length: match[0].length,
        },
      ),
    );
  }
  return diagnostics;
}

function unusedVariableDiagnostics(compilation: MarkdownCompilation): Diagnostic[] {
  const declared = Object.keys(compilation.story.vars);
  if (declared.length === 0) {
    return [];
  }
  const used = collectUsedVariables(Object.values(compilation.scenes).flat());
  const diagnostics: Diagnostic[] = [];
  for (const name of declared) {
    if (used.has(name)) {
      continue;
    }
    const location = compilation.frontmatter.locate(['vars', name]);
    diagnostics.push(
      warningDiagnostic(
        'CRB015',
        `Variable "${name}" is declared but never used.`,
        location,
        'Remove it from "vars" or reference it from prose, a condition, or a directive.',
      ),
    );
  }
  return diagnostics;
}

/**
 * Structural lint for a compiled Markdown story.
 *
 * Combines config/frontmatter diagnostics, core graph validation, asset and
 * determinism checks, and unused-variable/missing-ending warnings.
 */
export function lintStory(
  compilation: MarkdownCompilation,
  options: LintOptions = {},
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [...compilation.diagnostics];
  const hasExtensions = compilation.config.extensions !== undefined;
  const validationStory: StoryDefinition = {
    ...compilation.story,
    ...(options.handlers === undefined ? {} : { handlers: options.handlers }),
    ...(options.components === undefined ? {} : { components: options.components }),
  };

  for (const diagnostic of validateStory(validationStory)) {
    if (
      hasExtensions &&
      options.handlers === undefined &&
      options.components === undefined &&
      diagnostic.code === 'CRB011'
    ) {
      continue;
    }
    diagnostics.push(diagnostic);
  }

  if (options.availableAssets !== undefined) {
    const available = new Set(options.availableAssets);
    for (const [asset, source] of firstAssetSources(Object.values(compilation.scenes).flat())) {
      if (!available.has(asset)) {
        diagnostics.push(
          errorDiagnostic(
            'CRB007',
            `Missing asset "${asset}". Add it to the project assets or fix the directive.`,
            source,
          ),
        );
      }
    }
  }

  if (!hasEnding(Object.values(compilation.scenes).flat())) {
    const source = compilation.sceneList[0]?.source ?? {
      file: compilation.frontmatter.locate([]).file,
      line: 1,
    };
    diagnostics.push(
      warningDiagnostic(
        'CRB016',
        'Story has no ending. Add a scene that uses "::end <ending-id>".',
        source,
      ),
    );
  }

  diagnostics.push(...unusedVariableDiagnostics(compilation));
  diagnostics.push(
    ...nondeterminismDiagnostics(
      options.source ?? compilation.source,
      compilation.frontmatter.locate([]).file,
    ),
  );

  return sortDiagnostics(dedupeDiagnostics(diagnostics));
}

// ---------------------------------------------------------------------------
// story.index.json
// ---------------------------------------------------------------------------

function compactSource(source: SourceLocation | undefined): SourceLocation | undefined {
  if (source === undefined) {
    return undefined;
  }
  return { file: source.file, line: source.line };
}

function indexCondition(condition: Condition): string {
  if (isExpressionNodeValue(condition)) {
    return getExpressionText(condition) ?? '<expression>';
  }
  return typeof condition === 'boolean' ? String(condition) : '<function>';
}

function indexValue(value: unknown): unknown {
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'type' in value &&
    typeof (value as { type?: unknown }).type === 'string'
  ) {
    const text = getExpressionText(value as ExpressionNode);
    if (text !== undefined) {
      return text;
    }
  }
  return value;
}

function indexCommand(command: Command): StoryIndexCommand {
  const source = compactSource(command.source);
  const sourceField = source === undefined ? {} : { source };

  switch (command.type) {
    case 'if':
      return {
        type: 'if',
        condition: indexCondition(command.condition),
        consequent: command.consequent.map(indexCommand),
        ...(command.alternate === undefined
          ? {}
          : { alternate: command.alternate.map(indexCommand) }),
        ...sourceField,
      };

    case 'choice':
      return {
        type: 'choice',
        options: command.options.map((option) => ({
          text: option.text,
          to: option.to,
          ...(option.when === undefined ? {} : { condition: indexCondition(option.when) }),
        })),
        ...sourceField,
      };

    case 'set':
      return {
        type: 'set',
        name: command.name,
        op: command.op,
        value: indexValue(command.value),
        ...sourceField,
      };

    default: {
      const { source: _source, ...rest } = command;
      return { ...rest, ...sourceField } as StoryIndexCommand;
    }
  }
}

function collectIndexMetadata(
  commands: readonly Command[],
  assets: Set<string>,
  characters: Set<string>,
): void {
  walkCommands(commands, (command) => {
    if (command.type === 'bg' || command.type === 'music' || command.type === 'sfx') {
      assets.add(command.asset);
    }
    if (command.type === 'say') {
      characters.add(command.speaker);
    }
    if (command.type === 'show' || command.type === 'hide') {
      characters.add(command.character);
    }
  });
}

/**
 * Build the read-only `story.index.json` payload.
 *
 * Commands keep their source file/line, conditions are rendered as the
 * original source expression, and per-choice effects are omitted because the
 * index is for navigation and review rather than execution.
 */
export function buildStoryIndex(
  compilation: Pick<MarkdownCompilation, 'config' | 'story' | 'scenes' | 'sceneList'>,
): StoryIndex {
  const scenes: Record<string, StoryIndexScene> = {};
  const assets = new Set<string>();
  const characters = new Set<string>(Object.keys(compilation.story.characters));

  for (const scene of compilation.sceneList) {
    const commands = compilation.scenes[scene.id] ?? [];
    collectIndexMetadata(commands, assets, characters);
    scenes[scene.id] = {
      source: compactSource(scene.source) as SourceLocation,
      commands: commands.map(indexCommand),
    };
  }

  return {
    formatVersion: 1,
    story: {
      id: compilation.story.id,
      title: compilation.story.title,
      start: compilation.story.start,
      version: compilation.story.version,
    },
    scenes,
    assets: [...assets],
    characters: [...characters],
  };
}
