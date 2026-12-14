import {
  type BuildTarget,
  type CharacterDef,
  DEFAULT_BUILD_TARGETS,
  DEFAULT_PLAYER_CONFIG,
  type Diagnostic,
  type JsonObject,
  type JsonValue,
  type PlayerConfig,
  type PresentationMode,
  type RewindMode,
  type StoryConfig,
  suggestName,
  type TextSpeed,
} from '@crumb/core';

import type { FrontmatterPath, FrontmatterResult } from './frontmatter';

export interface DefaultStoryConfig {
  readonly version: string;
  readonly vars: Readonly<JsonObject>;
  readonly characters: Readonly<Record<string, CharacterDef>>;
  readonly player: Readonly<PlayerConfig>;
  readonly build: {
    readonly targets: readonly BuildTarget[];
  };
}

/** Engine defaults for fields omitted from Markdown frontmatter. */
export const DEFAULT_STORY_CONFIG: DefaultStoryConfig = Object.freeze({
  version: '0.1.0',
  vars: Object.freeze({}),
  characters: Object.freeze({}),
  player: DEFAULT_PLAYER_CONFIG,
  build: Object.freeze({ targets: Object.freeze([...DEFAULT_BUILD_TARGETS]) }),
});

export interface StoryConfigValidation {
  config: StoryConfig;
  diagnostics: Diagnostic[];
}

const ROOT_KEYS = [
  'id',
  'title',
  'start',
  'version',
  'vars',
  'characters',
  'player',
  'build',
  'extensions',
] as const;

const JS_ONLY_KEYS = new Set(['scenes', 'handlers', 'components']);
const PLAYER_KEYS = [
  'presentation',
  'rewind',
  'textSpeed',
  'autoAdvance',
  'showUnavailableChoices',
] as const;
const BUILD_KEYS = ['targets', 'appId'] as const;
const CHARACTER_KEYS = ['name', 'color'] as const;

const PRESENTATIONS: readonly PresentationMode[] = ['vn', 'reader'];
const REWINDS: readonly RewindMode[] = ['choices', 'off'];
const TEXT_SPEEDS: readonly TextSpeed[] = ['slow', 'normal', 'fast', 'instant'];
const BUILD_TARGETS: readonly BuildTarget[] = ['web', 'windows', 'android'];

const STORY_ID = /^[a-z][a-z0-9-]*$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const APP_ID = /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z][A-Za-z0-9-]*)+$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  return typeof value === 'object' ? 'an object' : String(value);
}

function schemaError(
  result: FrontmatterResult,
  path: FrontmatterPath,
  message: string,
  suggestion?: string,
): Diagnostic {
  const location = result.locate(path);
  return {
    severity: 'error',
    code: 'CRB009',
    message,
    file: location.file,
    line: location.line,
    ...(location.column === undefined ? {} : { column: location.column }),
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function unknownKeyError(
  result: FrontmatterResult,
  path: FrontmatterPath,
  key: string,
  label: string,
  candidates: readonly string[],
): Diagnostic {
  const suggestion = suggestName(key, candidates);
  return schemaError(
    result,
    path,
    `Unknown ${label} "${key}".`,
    suggestion === undefined ? undefined : `Did you mean "${suggestion}"?`,
  );
}

function findInvalidJsonPath(
  value: unknown,
  path: FrontmatterPath = [],
  depth = 0,
): FrontmatterPath | undefined {
  if (depth > 100) {
    return path;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return undefined;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? undefined : path;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const invalid = findInvalidJsonPath(value[index], [...path, index], depth + 1);
      if (invalid !== undefined) {
        return invalid;
      }
    }
    return undefined;
  }
  if (isPlainRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      const invalid = findInvalidJsonPath(item, [...path, key], depth + 1);
      if (invalid !== undefined) {
        return invalid;
      }
    }
    return undefined;
  }
  return path;
}

function fallbackConfig(): StoryConfig {
  return {
    id: '',
    title: '',
    start: '',
    version: DEFAULT_STORY_CONFIG.version,
    vars: {},
    characters: {},
    player: { ...DEFAULT_PLAYER_CONFIG },
    build: {
      targets: [...DEFAULT_BUILD_TARGETS],
      appId: 'com.crumb.story',
    },
  };
}

function readEnum<T extends string>(
  value: unknown,
  label: string,
  path: FrontmatterPath,
  allowed: readonly T[],
  result: FrontmatterResult,
  diagnostics: Diagnostic[],
): T | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  const options = allowed.map((item) => `"${item}"`).join(', ');
  const suggestion = typeof value === 'string' ? suggestName(value, allowed) : undefined;
  diagnostics.push(
    schemaError(
      result,
      path,
      `Invalid "${label}" value ${describeValue(value)}; expected one of ${options}.`,
      suggestion === undefined ? undefined : `Did you mean "${suggestion}"?`,
    ),
  );
  return undefined;
}

function readBoolean(
  value: unknown,
  label: string,
  path: FrontmatterPath,
  result: FrontmatterResult,
  diagnostics: Diagnostic[],
): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  diagnostics.push(schemaError(result, path, `Expected "${label}" to be a boolean.`));
  return undefined;
}

function isSafeProjectPath(value: string): boolean {
  if (value.length === 0 || value.startsWith('/') || value.includes('\\') || value.includes('\0')) {
    return false;
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) {
    return false;
  }
  return value.split('/').every((segment) => segment !== '' && segment !== '..');
}

export function validateStoryConfig(result: FrontmatterResult): StoryConfigValidation {
  const diagnostics: Diagnostic[] = [];

  if (result.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return { config: fallbackConfig(), diagnostics };
  }

  if (!result.hasFrontmatter || result.data === undefined) {
    diagnostics.push(
      schemaError(
        result,
        [],
        'Markdown story is missing YAML frontmatter config between "---" lines.',
      ),
    );
    return { config: fallbackConfig(), diagnostics };
  }

  const data: Record<string, unknown> = isPlainRecord(result.data) ? result.data : {};
  if (result.data !== null && !isPlainRecord(result.data)) {
    diagnostics.push(
      schemaError(result, [], 'Story frontmatter must be a mapping of config fields.'),
    );
    return { config: fallbackConfig(), diagnostics };
  }

  for (const key of Object.keys(data)) {
    if ((ROOT_KEYS as readonly string[]).includes(key)) {
      continue;
    }
    if (JS_ONLY_KEYS.has(key)) {
      const replacement = key === 'scenes' ? 'the Markdown body' : 'an "extensions" module';
      diagnostics.push(
        schemaError(
          result,
          [key],
          `Field "${key}" is only supported in JS stories; use ${replacement} in Markdown.`,
        ),
      );
      continue;
    }
    diagnostics.push(unknownKeyError(result, [key], key, 'story config key', ROOT_KEYS));
  }

  let id = '';
  if (!Object.hasOwn(data, 'id')) {
    diagnostics.push(schemaError(result, ['id'], 'Missing required story config field "id".'));
  } else if (typeof data.id !== 'string') {
    diagnostics.push(schemaError(result, ['id'], 'Expected "id" to be a string.'));
  } else {
    id = data.id;
    if (!STORY_ID.test(id)) {
      diagnostics.push(
        schemaError(
          result,
          ['id'],
          `Invalid story id "${id}"; expected a lowercase slug.`,
          'Use lowercase letters, digits, and hyphens, starting with a letter.',
        ),
      );
    }
  }

  let title = '';
  if (!Object.hasOwn(data, 'title')) {
    diagnostics.push(
      schemaError(result, ['title'], 'Missing required story config field "title".'),
    );
  } else if (typeof data.title !== 'string') {
    diagnostics.push(schemaError(result, ['title'], 'Expected "title" to be a string.'));
  } else {
    title = data.title;
    if (title.trim().length === 0) {
      diagnostics.push(schemaError(result, ['title'], 'Story title must not be empty.'));
    }
  }

  let start = '';
  if (!Object.hasOwn(data, 'start')) {
    diagnostics.push(
      schemaError(result, ['start'], 'Missing required story config field "start".'),
    );
  } else if (typeof data.start !== 'string') {
    diagnostics.push(schemaError(result, ['start'], 'Expected "start" to be a string.'));
  } else {
    start = data.start;
    if (start.trim().length === 0) {
      diagnostics.push(schemaError(result, ['start'], 'Story config is missing "start".'));
    }
  }

  let version: string = DEFAULT_STORY_CONFIG.version;
  if (data.version !== undefined) {
    if (typeof data.version !== 'string') {
      diagnostics.push(schemaError(result, ['version'], 'Expected "version" to be a string.'));
    } else if (!SEMVER.test(data.version)) {
      diagnostics.push(
        schemaError(
          result,
          ['version'],
          `Invalid story version "${data.version}"; expected semver.`,
        ),
      );
    } else {
      version = data.version;
    }
  }

  const varEntries: Array<[string, JsonValue]> = [];
  if (data.vars !== undefined) {
    if (!isPlainRecord(data.vars)) {
      diagnostics.push(schemaError(result, ['vars'], 'Field "vars" must be a mapping.'));
    } else {
      for (const [name, value] of Object.entries(data.vars)) {
        const invalid = findInvalidJsonPath(value);
        if (invalid !== undefined) {
          diagnostics.push(
            schemaError(
              result,
              ['vars', name, ...invalid],
              `Variable "${name}" must be JSON-compatible (string, number, boolean, null, array, or object).`,
            ),
          );
        } else {
          varEntries.push([name, value as JsonValue]);
        }
      }
    }
  }
  const vars: JsonObject = Object.fromEntries(varEntries);

  const characterEntries: Array<[string, CharacterDef]> = [];
  if (data.characters !== undefined) {
    if (!isPlainRecord(data.characters)) {
      diagnostics.push(
        schemaError(result, ['characters'], 'Field "characters" must be a mapping.'),
      );
    } else {
      for (const [speaker, raw] of Object.entries(data.characters)) {
        if (!isPlainRecord(raw)) {
          diagnostics.push(
            schemaError(
              result,
              ['characters', speaker],
              `Character "${speaker}" must be a mapping with a "name".`,
            ),
          );
          continue;
        }

        for (const key of Object.keys(raw)) {
          if (!(CHARACTER_KEYS as readonly string[]).includes(key)) {
            const suggestion = suggestName(key, CHARACTER_KEYS);
            diagnostics.push(
              schemaError(
                result,
                ['characters', speaker, key],
                `Unknown character key "${key}" for "${speaker}".`,
                suggestion === undefined ? undefined : `Did you mean "${suggestion}"?`,
              ),
            );
          }
        }

        let name: string | undefined;
        if (!Object.hasOwn(raw, 'name')) {
          diagnostics.push(
            schemaError(
              result,
              ['characters', speaker, 'name'],
              `Character "${speaker}" is missing "name".`,
            ),
          );
        } else if (typeof raw.name !== 'string') {
          diagnostics.push(
            schemaError(
              result,
              ['characters', speaker, 'name'],
              `Expected "characters.${speaker}.name" to be a string.`,
            ),
          );
        } else if (raw.name.trim().length === 0) {
          diagnostics.push(
            schemaError(
              result,
              ['characters', speaker, 'name'],
              `Character "${speaker}" name must not be empty.`,
            ),
          );
        } else {
          name = raw.name;
        }

        let color: string | undefined;
        if (raw.color !== undefined) {
          if (typeof raw.color !== 'string') {
            diagnostics.push(
              schemaError(
                result,
                ['characters', speaker, 'color'],
                `Expected "characters.${speaker}.color" to be a string.`,
              ),
            );
          } else {
            color = raw.color;
          }
        }

        if (name !== undefined) {
          characterEntries.push([speaker, color === undefined ? { name } : { name, color }]);
        }
      }
    }
  }
  const characters: Record<string, CharacterDef> = Object.fromEntries(characterEntries);

  const player: PlayerConfig = { ...DEFAULT_PLAYER_CONFIG };
  if (data.player !== undefined) {
    if (!isPlainRecord(data.player)) {
      diagnostics.push(schemaError(result, ['player'], 'Field "player" must be a mapping.'));
    } else {
      for (const key of Object.keys(data.player)) {
        if (!(PLAYER_KEYS as readonly string[]).includes(key)) {
          diagnostics.push(
            unknownKeyError(result, ['player', key], key, 'player key', PLAYER_KEYS),
          );
        }
      }
      const raw = data.player;
      player.presentation =
        readEnum(
          raw.presentation,
          'player.presentation',
          ['player', 'presentation'],
          PRESENTATIONS,
          result,
          diagnostics,
        ) ?? player.presentation;
      player.rewind =
        readEnum(raw.rewind, 'player.rewind', ['player', 'rewind'], REWINDS, result, diagnostics) ??
        player.rewind;
      player.textSpeed =
        readEnum(
          raw.textSpeed,
          'player.textSpeed',
          ['player', 'textSpeed'],
          TEXT_SPEEDS,
          result,
          diagnostics,
        ) ?? player.textSpeed;
      player.autoAdvance =
        readBoolean(
          raw.autoAdvance,
          'player.autoAdvance',
          ['player', 'autoAdvance'],
          result,
          diagnostics,
        ) ?? player.autoAdvance;
      player.showUnavailableChoices =
        readBoolean(
          raw.showUnavailableChoices,
          'player.showUnavailableChoices',
          ['player', 'showUnavailableChoices'],
          result,
          diagnostics,
        ) ?? player.showUnavailableChoices;
    }
  }

  let targets: BuildTarget[] = [...DEFAULT_BUILD_TARGETS];
  let appId: string | undefined;
  if (data.build !== undefined) {
    if (!isPlainRecord(data.build)) {
      diagnostics.push(schemaError(result, ['build'], 'Field "build" must be a mapping.'));
    } else {
      for (const key of Object.keys(data.build)) {
        if (!(BUILD_KEYS as readonly string[]).includes(key)) {
          diagnostics.push(unknownKeyError(result, ['build', key], key, 'build key', BUILD_KEYS));
        }
      }

      if (data.build.targets !== undefined) {
        if (!Array.isArray(data.build.targets)) {
          diagnostics.push(
            schemaError(result, ['build', 'targets'], 'Expected "build.targets" to be an array.'),
          );
        } else if (data.build.targets.length === 0) {
          diagnostics.push(
            schemaError(result, ['build', 'targets'], 'Build targets must not be empty.'),
          );
        } else {
          const parsed: BuildTarget[] = [];
          let valid = true;
          for (const [index, target] of data.build.targets.entries()) {
            if (
              typeof target !== 'string' ||
              !(BUILD_TARGETS as readonly string[]).includes(target)
            ) {
              diagnostics.push(
                schemaError(
                  result,
                  ['build', 'targets', index],
                  `Invalid build target ${describeValue(target)}; expected one of ${BUILD_TARGETS.map((item) => `"${item}"`).join(', ')}.`,
                ),
              );
              valid = false;
            } else {
              parsed.push(target as BuildTarget);
            }
          }
          if (valid) {
            targets = parsed;
          }
        }
      }

      if (data.build.appId !== undefined) {
        if (typeof data.build.appId !== 'string') {
          diagnostics.push(
            schemaError(result, ['build', 'appId'], 'Expected "build.appId" to be a string.'),
          );
        } else if (!APP_ID.test(data.build.appId)) {
          diagnostics.push(
            schemaError(
              result,
              ['build', 'appId'],
              `Invalid appId "${data.build.appId}"; expected reverse-DNS.`,
            ),
          );
        } else {
          appId = data.build.appId;
        }
      }
    }
  }

  let extensions: string | undefined;
  if (data.extensions !== undefined) {
    if (typeof data.extensions !== 'string') {
      diagnostics.push(
        schemaError(result, ['extensions'], 'Expected "extensions" to be a string.'),
      );
    } else if (!isSafeProjectPath(data.extensions)) {
      diagnostics.push(
        schemaError(
          result,
          ['extensions'],
          'Field "extensions" must be a project-relative local path.',
        ),
      );
    } else {
      extensions = data.extensions;
    }
  }

  const config: StoryConfig = {
    id,
    title,
    start,
    version,
    vars,
    characters,
    player,
    build: {
      targets,
      appId: appId ?? `com.crumb.${id || 'story'}`,
    },
    ...(extensions === undefined ? {} : { extensions }),
  };

  return { config, diagnostics };
}
