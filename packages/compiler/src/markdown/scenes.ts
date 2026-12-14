import {
  type CharacterDef,
  type Command,
  type Diagnostic,
  defineStory,
  type SourceLocation,
  type StoryConfig,
  type StoryDefinition,
} from '@crumb/core';

import { validateStoryConfig } from '../config';
import { parseFrontmatter } from '../frontmatter';
import { compileParagraph } from './dialogue';
import { type MarkdownBlock, type MarkdownDocument, parseMarkdown } from './parse';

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

/**
 * Split a parsed document into `##` scenes and compile prose commands.
 *
 * Choices, conditions, and directives are retained on `MarkdownScene.blocks`
 * for the later compiler passes; this pass is deliberately prose-only.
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
    if (block.type === 'paragraph') {
      const compiled = compileParagraph(block, { characters });
      current.commands.push(...compiled.commands);
      diagnostics.push(...compiled.diagnostics);
    }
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
