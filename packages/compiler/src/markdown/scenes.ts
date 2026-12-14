import {
  type CharacterDef,
  type Command,
  type Diagnostic,
  defineStory,
  type ExpressionNode,
  type SourceLocation,
  type StoryConfig,
  type StoryDefinition,
} from '@crumb/core';

import { validateStoryConfig } from '../config';
import { parseFrontmatter } from '../frontmatter';
import { compileChoiceGroup } from './choices';
import { compileParagraph } from './dialogue';
import { compileCondition, compileDirective } from './directives';
import {
  type MarkdownBlock,
  type MarkdownDirective,
  type MarkdownDocument,
  parseMarkdown,
} from './parse';

export interface MarkdownScene {
  id: string;
  /** Heading text with the explicit `{#id}` marker removed. */
  name: string;
  /** Alias for `name`, kept for index and UI consumers. */
  title: string;
  source: SourceLocation;
  line: number;
  column: number;
  commands: Command[];
  /** Blocks that belong to this scene, including choices and directives. */
  blocks: MarkdownBlock[];
}

export interface ExtractScenesOptions {
  characters?: Readonly<Record<string, CharacterDef>>;
}

export type SceneCharacters = Readonly<Record<string, CharacterDef>>;

function charactersFrom(options: ExtractScenesOptions | SceneCharacters): SceneCharacters {
  if ('characters' in options) {
    return (options as ExtractScenesOptions).characters ?? {};
  }
  return options as SceneCharacters;
}

export interface SceneExtraction {
  scenes: Record<string, Command[]>;
  sceneList: MarkdownScene[];
  diagnostics: Diagnostic[];
}

interface SequenceCompilation {
  commands: Command[];
  diagnostics: Diagnostic[];
  next: number;
  stopped?: 'else' | 'endif';
}

function structureError(block: MarkdownBlock, message: string): Diagnostic {
  return {
    severity: 'error',
    code: 'CRB008',
    message,
    file: block.source.file,
    line: block.source.line,
    column: block.column,
    length: Math.max(1, block.raw.trim().length),
  };
}

function expressionOffset(directive: MarkdownDirective, text: string): number {
  const index = directive.raw.indexOf(text);
  return Math.max(index, 0);
}

function compileSequence(
  blocks: readonly MarkdownBlock[],
  start: number,
  characters: SceneCharacters,
  stops: ReadonlySet<'else' | 'endif'>,
): SequenceCompilation {
  const commands: Command[] = [];
  const diagnostics: Diagnostic[] = [];
  let index = start;

  while (index < blocks.length) {
    const block = blocks[index] as MarkdownBlock;

    if (block.type === 'directive' && (block.name === 'else' || block.name === 'endif')) {
      if (stops.has(block.name)) {
        return { commands, diagnostics, next: index, stopped: block.name };
      }
      diagnostics.push(
        structureError(block, `Unexpected ::${block.name} without a matching ::if.`),
      );
      index += 1;
      continue;
    }

    if (block.type === 'directive' && block.name === 'if') {
      const conditionText = block.argument.trim();
      let condition: ExpressionNode | undefined;
      if (conditionText.length === 0) {
        diagnostics.push(structureError(block, '::if requires a condition expression.'));
      } else {
        const compiled = compileCondition(conditionText, {
          source: block.source,
          column: block.column + expressionOffset(block, conditionText),
        });
        diagnostics.push(...compiled.diagnostics);
        condition = compiled.node;
      }

      const consequent = compileSequence(blocks, index + 1, characters, new Set(['else', 'endif']));
      diagnostics.push(...consequent.diagnostics);
      let alternate: Command[] | undefined;
      let next = consequent.next;

      if (consequent.stopped === 'else') {
        const alternative = compileSequence(
          blocks,
          consequent.next + 1,
          characters,
          new Set(['endif']),
        );
        diagnostics.push(...alternative.diagnostics);
        alternate = alternative.commands;
        if (alternative.stopped === 'endif') {
          next = alternative.next + 1;
        } else {
          diagnostics.push(structureError(block, '::if is missing a matching ::endif.'));
          next = alternative.next;
        }
      } else if (consequent.stopped === 'endif') {
        next = consequent.next + 1;
      } else {
        diagnostics.push(structureError(block, '::if is missing a matching ::endif.'));
        next = consequent.next;
      }

      if (condition !== undefined) {
        commands.push({
          type: 'if',
          condition,
          consequent: consequent.commands,
          ...(alternate === undefined ? {} : { alternate }),
          source: block.source,
        });
      }
      index = next;
      continue;
    }

    if (block.type === 'directive') {
      const compiled = compileDirective(block);
      if (compiled.command !== undefined) {
        commands.push(compiled.command);
      }
      diagnostics.push(...compiled.diagnostics);
      index += 1;
      continue;
    }

    if (block.type === 'list') {
      const compiled = compileChoiceGroup(block, {
        compileEffects: (nested) => {
          const result = compileSequence(nested, 0, characters, new Set());
          return { commands: result.commands, diagnostics: result.diagnostics };
        },
      });
      if (compiled.command !== undefined) {
        commands.push(compiled.command);
      }
      diagnostics.push(...compiled.diagnostics);
      index += 1;
      continue;
    }

    if (block.type === 'paragraph') {
      const compiled = compileParagraph(block, { characters });
      commands.push(...compiled.commands);
      diagnostics.push(...compiled.diagnostics);
    }

    index += 1;
  }

  return { commands, diagnostics, next: blocks.length };
}

/**
 * Split a parsed document into `##` scenes and compile their commands.
 *
 * The second argument accepts either `{ characters }` or a character map
 * directly, since both shapes are convenient for callers.
 */
export function extractScenes(
  document: MarkdownDocument,
  context: ExtractScenesOptions | SceneCharacters = {},
): SceneExtraction {
  const characters = charactersFrom(context);
  const scenes: Record<string, Command[]> = {};
  const sceneList: MarkdownScene[] = [];
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  let current: MarkdownScene | undefined;

  for (const block of document.blocks) {
    if (block.type === 'heading') {
      if (block.depth !== 2) {
        continue;
      }

      let id = block.id;
      if (id === undefined || id.length === 0) {
        id = `scene-${sceneList.length + 1}`;
        diagnostics.push({
          severity: 'error',
          code: 'CRB014',
          message:
            'Scene heading does not produce a valid scene ID; add text or an explicit "{#scene-id}".',
          file: block.source.file,
          line: block.source.line,
          column: block.column,
          length: block.raw.trim().length,
        });
      }

      const duplicate = seen.has(id);
      if (duplicate) {
        diagnostics.push({
          severity: 'error',
          code: 'CRB002',
          message: `Duplicate scene ID "${id}". Scene IDs must be unique.`,
          file: block.source.file,
          line: block.source.line,
          column: block.column,
          length: block.raw.trim().length,
        });
      }

      const name = block.text.length === 0 ? id : block.text;
      const scene: MarkdownScene = {
        id,
        name,
        title: name,
        source: block.source,
        line: block.source.line,
        column: block.column,
        commands: [],
        blocks: [],
      };
      sceneList.push(scene);
      if (!duplicate) {
        seen.add(id);
        scenes[id] = scene.commands;
      }
      current = scene;
      continue;
    }

    if (!current) {
      // Document headings and other preamble blocks do not belong to a scene.
      continue;
    }

    current.blocks.push(block);
  }

  for (const scene of sceneList) {
    const compiled = compileSequence(scene.blocks, 0, characters, new Set());
    scene.commands.push(...compiled.commands);
    diagnostics.push(...compiled.diagnostics);
  }

  return { scenes, sceneList, diagnostics };
}

export interface CompileMarkdownOptions {
  /** Source file name used in diagnostics and command locations. */
  file?: string;
}

export interface MarkdownCompilation {
  config: StoryConfig;
  story: StoryDefinition;
  scenes: Record<string, Command[]>;
  sceneList: MarkdownScene[];
  document: MarkdownDocument;
  body: string;
  lineOffset: number;
  diagnostics: Diagnostic[];
}

/**
 * Compile a Markdown story entry to normalized config and scene commands.
 *
 * Frontmatter diagnostics are returned alongside the compiled body so callers
 * can still inspect prose and show precise errors in one pass.
 */
export function compileMarkdown(
  source: string,
  options: CompileMarkdownOptions = {},
): MarkdownCompilation {
  const file = options.file ?? '<markdown>';
  const frontmatter = parseFrontmatter(source, { file });
  const validation = validateStoryConfig(frontmatter);
  const document = parseMarkdown(frontmatter.body, {
    file,
    lineOffset: frontmatter.lineOffset,
  });
  const extraction = extractScenes(document, {
    characters: validation.config.characters ?? {},
  });
  const diagnostics: Diagnostic[] = [
    ...frontmatter.diagnostics,
    ...validation.diagnostics,
    ...document.diagnostics,
    ...extraction.diagnostics,
  ];
  const story = defineStory({ ...validation.config, scenes: extraction.scenes });

  return {
    config: validation.config,
    story,
    scenes: extraction.scenes,
    sceneList: extraction.sceneList,
    document,
    body: frontmatter.body,
    lineOffset: frontmatter.lineOffset,
    diagnostics,
  };
}

/** Deliberate aliases for callers that name the whole compilation step. */
export const compileMarkdownStory = compileMarkdown;
export const compileMarkdownScenes = compileMarkdown;
export const compileScenes = compileMarkdown;
export const parseScenes = compileMarkdown;
