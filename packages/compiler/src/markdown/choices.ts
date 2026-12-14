import type { ChoiceCommand, ChoiceOption, Command, Diagnostic } from '@crumb/core';

import type { VariableTypes } from '../expressions/types';
import { compileCondition } from './directives';
import type { MarkdownBlock, MarkdownList, MarkdownListItem } from './parse';

const CHOICE_ITEM = /^\[([^\]]*)\]\(([^)\s]+)\)(?:\s+if\s+([\s\S]+))?$/;

export interface ParsedChoiceItem {
  text: string;
  to: string;
  condition?: string;
}

export interface ChoiceCompilationOptions {
  /** Variable types used to type-check `if` conditions. */
  variables?: VariableTypes;
  /** Compile the indented directives that run after a choice is selected. */
  compileEffects: (blocks: readonly MarkdownBlock[]) => {
    commands: Command[];
    diagnostics: Diagnostic[];
  };
}

export interface ChoiceCompilation {
  command?: ChoiceCommand;
  diagnostics: Diagnostic[];
}

function itemError(item: MarkdownListItem, message: string): Diagnostic {
  return {
    severity: 'error',
    code: 'CRB008',
    message,
    file: item.source.file,
    line: item.source.line,
    column: item.column,
    length: Math.max(1, item.raw.trim().length),
  };
}

/** Parse `[Label](scene-id) if condition` from a list item. */
export function parseChoiceItem(item: MarkdownListItem): ParsedChoiceItem | undefined {
  const match = CHOICE_ITEM.exec(item.text.trim());
  if (!match) {
    return undefined;
  }
  const condition = match[3]?.trim();
  return {
    text: (match[1] ?? '').trim(),
    to: (match[2] ?? '').trim(),
    ...(condition === undefined || condition.length === 0 ? {} : { condition }),
  };
}

/**
 * Compile one contiguous list into a choice command. Indented item blocks
 * become that option's `do` commands.
 */
export function compileChoiceGroup(
  list: MarkdownList,
  options: ChoiceCompilationOptions,
): ChoiceCompilation {
  const diagnostics: Diagnostic[] = [];
  const choices: ChoiceOption[] = [];

  for (const item of list.items) {
    const parsed = parseChoiceItem(item);
    if (!parsed) {
      diagnostics.push(
        itemError(item, 'Expected a choice item in the form "- [Label](scene-id)".'),
      );
      continue;
    }
    if (parsed.text.length === 0) {
      diagnostics.push(itemError(item, 'Choice labels must not be empty.'));
      continue;
    }

    let when: ChoiceOption['when'];
    if (parsed.condition !== undefined) {
      const ifIndex = item.raw.indexOf(' if ');
      const offset = ifIndex < 0 ? 0 : ifIndex + 4;
      const compiled = compileCondition(
        parsed.condition,
        {
          source: item.source,
          column: item.column + offset,
        },
        0,
        options.variables,
      );
      diagnostics.push(...compiled.diagnostics);
      if (compiled.node === undefined) {
        continue;
      }
      when = compiled.node;
    }

    const effects = options.compileEffects(item.blocks);
    diagnostics.push(...effects.diagnostics);

    const option: ChoiceOption = {
      text: parsed.text,
      to: parsed.to,
      ...(when === undefined ? {} : { when }),
      ...(effects.commands.length === 0 ? {} : { do: effects.commands }),
    };
    choices.push(option);
  }

  if (choices.length === 0) {
    return { diagnostics };
  }

  return {
    command: { type: 'choice', options: choices, source: list.source },
    diagnostics,
  };
}
