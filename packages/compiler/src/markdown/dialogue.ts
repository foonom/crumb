import {
  type CharacterDef,
  type Command,
  type Diagnostic,
  type NarrateCommand,
  type SayCommand,
  suggestName,
} from '@crumb/core';

import type { MarkdownBlock, MarkdownParagraph } from './parse';

export interface ProseOptions {
  characters?: Readonly<Record<string, CharacterDef>>;
}

export interface ProseCompilation {
  commands: Command[];
  diagnostics: Diagnostic[];
}

export interface ParsedDialogue {
  /** Speaker label exactly as authored, without the bold markers or colon. */
  label: string;
  /** Inline Markdown after the speaker label, unchanged apart from surrounding space. */
  text: string;
}

const DIALOGUE = /^\*\*([^*\n]+?):\*\*(?:[ \t]+([\s\S]*))?$/;

/** Detect `**Speaker:** text` paragraphs and split the label from the prose. */
export function parseDialogue(text: string): ParsedDialogue | undefined {
  const match = DIALOGUE.exec(text);
  if (!match) {
    return undefined;
  }
  const label = (match[1] ?? '').trim();
  if (label.length === 0) {
    return undefined;
  }
  return { label, text: (match[2] ?? '').trim() };
}

interface SpeakerResolution {
  speaker: string;
  known: boolean;
  suggestion?: string;
}

function resolveSpeaker(
  label: string,
  characters: Readonly<Record<string, CharacterDef>>,
): SpeakerResolution {
  if (Object.hasOwn(characters, label)) {
    return { speaker: label, known: true };
  }

  for (const [id, character] of Object.entries(characters)) {
    if (character.name === label) {
      return { speaker: id, known: true };
    }
  }

  const lower = label.toLowerCase();
  for (const [id, character] of Object.entries(characters)) {
    if (id.toLowerCase() === lower || character.name.toLowerCase() === lower) {
      return { speaker: id, known: true };
    }
  }

  const candidates = [
    ...Object.keys(characters),
    ...Object.values(characters).map((character) => character.name),
  ];
  const suggestion = suggestName(label, candidates);
  return {
    speaker: label,
    known: false,
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function narration(block: MarkdownParagraph): NarrateCommand {
  return {
    type: 'narrate',
    text: block.text,
    source: block.source,
  };
}

function dialogue(block: MarkdownParagraph, parsed: ParsedDialogue): SayCommand {
  return {
    type: 'say',
    speaker: parsed.label,
    text: parsed.text,
    source: block.source,
  };
}

/**
 * Compile one prose paragraph to a narration or dialogue command. Unknown
 * speakers still render, but produce a warning with a suggestion.
 */
export function compileParagraph(
  block: MarkdownParagraph,
  options: ProseOptions = {},
): ProseCompilation {
  const parsed = parseDialogue(block.text);
  if (!parsed) {
    return { commands: [narration(block)], diagnostics: [] };
  }

  const resolution = resolveSpeaker(parsed.label, options.characters ?? {});
  const command = dialogue(block, { ...parsed, label: resolution.speaker });
  if (resolution.known) {
    return { commands: [command], diagnostics: [] };
  }

  const labelColumn = block.column + 2;
  return {
    commands: [command],
    diagnostics: [
      {
        severity: 'warning',
        code: 'CRB013',
        message: `Unknown speaker "${parsed.label}". The literal name is rendered; add the speaker to "characters" to link a character ID.`,
        file: block.source.file,
        line: block.source.line,
        column: labelColumn,
        length: parsed.label.length,
        ...(resolution.suggestion === undefined
          ? {}
          : { suggestion: `Did you mean "${resolution.suggestion}"?` }),
      },
    ],
  };
}

/** Compile every paragraph in a block list; non-prose blocks are ignored. */
export function compileProse(
  blocks: readonly MarkdownBlock[],
  options: ProseOptions = {},
): ProseCompilation {
  const commands: Command[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const block of blocks) {
    if (block.type !== 'paragraph') {
      continue;
    }
    const compiled = compileParagraph(block, options);
    commands.push(...compiled.commands);
    diagnostics.push(...compiled.diagnostics);
  }

  return { commands, diagnostics };
}
