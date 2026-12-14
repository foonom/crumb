import path from 'node:path';

import { compileMarkdown, type MarkdownCompilation } from '@crumb/compiler';
import type { Diagnostic } from '@crumb/core';
import type { Plugin, ResolvedConfig } from 'vite';

const CRUMB_EXTENSION = '.crumb.md';

export interface CrumbPluginOptions {
  /** File suffix handled by the plugin. Defaults to `.crumb.md`. */
  extension?: string;
  /** Project root used to resolve frontmatter `extensions` paths. */
  root?: string;
}

/** A compile failure that carries machine-readable diagnostics. */
export class CrumbCompileError extends Error {
  readonly diagnostics: Diagnostic[];
  readonly file: string;

  constructor(file: string, diagnostics: readonly Diagnostic[]) {
    const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
    const lines = errors.map((diagnostic) => {
      const location = [
        diagnostic.file ?? file,
        diagnostic.line === undefined ? undefined : `:${diagnostic.line}`,
        diagnostic.column === undefined ? undefined : `:${diagnostic.column}`,
      ]
        .filter((part) => part !== undefined)
        .join('');
      return `${location} ${diagnostic.code} ${diagnostic.message}`;
    });
    super(
      `Unable to compile ${path.basename(file)}:\n${lines.join('\n') || 'Unknown compilation error.'}`,
    );
    this.name = 'CrumbCompileError';
    this.diagnostics = errors.map((diagnostic) => ({ ...diagnostic }));
    this.file = file;
  }
}

function isCrumbFile(id: string, extension: string): boolean {
  return id.split('?', 1)[0]?.endsWith(extension) ?? false;
}

function bareId(id: string): string {
  return id.split('?', 1)[0] ?? id;
}

function toImportSpecifier(fromFile: string, target: string): string {
  const relative = path.relative(path.dirname(fromFile), target).split(path.sep).join('/');
  if (relative.startsWith('.')) {
    return relative;
  }
  return `./${relative}`;
}

function extensionModuleCode(compilation: MarkdownCompilation, id: string, root: string): string {
  const story = JSON.stringify(compilation.story);
  const extensions = compilation.config.extensions;
  if (extensions === undefined) {
    return `const story = ${story};`;
  }

  const target = path.resolve(root, extensions);
  const specifier = toImportSpecifier(id, target);
  return [
    `import * as __crumbExtensions from ${JSON.stringify(specifier)};`,
    `const __crumbStory = ${story};`,
    'const __crumbHandlers = __crumbExtensions.handlers ?? __crumbExtensions.default?.handlers;',
    'const __crumbComponents = __crumbExtensions.components ?? __crumbExtensions.default?.components;',
    'const story = {',
    '  ...__crumbStory,',
    '  ...(__crumbHandlers ? { handlers: __crumbHandlers } : {}),',
    '  ...(__crumbComponents ? { components: __crumbComponents } : {}),',
    '};',
  ].join('\n');
}

function hmrCode(): string {
  return [
    'if (import.meta.hot) {',
    '  import.meta.hot.accept();',
    '  import.meta.hot.dispose((data) => {',
    '    data.crumbStory = story;',
    '    data.crumbDiagnostics = diagnostics;',
    '  });',
    '  const previous = import.meta.hot.data?.crumbStory;',
    '  if (previous && globalThis.dispatchEvent) {',
    "    globalThis.dispatchEvent(new CustomEvent('crumb:story-update', {",
    '      detail: { previous, story, diagnostics },',
    '    }));',
    '  }',
    '}',
  ].join('\n');
}

function renderModule(compilation: MarkdownCompilation, id: string, root: string): string {
  const diagnostics = JSON.stringify(compilation.diagnostics);
  return [
    extensionModuleCode(compilation, id, root),
    `export const diagnostics = ${diagnostics};`,
    'export default story;',
    hmrCode(),
    '',
  ].join('\n');
}

/**
 * Vite plugin that compiles `.crumb.md` imports to plain `StoryDefinition`
 * objects at transform time. Frontmatter `extensions` modules are imported and
 * merged so handlers/components keep working with hot reload.
 */
export function crumbPlugin(options: CrumbPluginOptions = {}): Plugin {
  const extension = options.extension ?? CRUMB_EXTENSION;
  let root = options.root ?? process.cwd();
  const storiesByDependency = new Map<string, Set<string>>();

  function rememberDependencies(id: string, compilation: MarkdownCompilation): void {
    const extensions = compilation.config.extensions;
    if (extensions === undefined) {
      return;
    }
    const target = path.resolve(root, extensions);
    const stories = storiesByDependency.get(target) ?? new Set<string>();
    stories.add(id);
    storiesByDependency.set(target, stories);
  }

  return {
    name: 'crumb',
    enforce: 'pre',

    configResolved(config: ResolvedConfig) {
      if (options.root === undefined) {
        root = config.root;
      }
    },

    transform(code, id) {
      if (!isCrumbFile(id, extension)) {
        return null;
      }
      const file = bareId(id);
      const compilation = compileMarkdown(code, { file });
      if (compilation.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
        throw new CrumbCompileError(file, compilation.diagnostics);
      }
      rememberDependencies(file, compilation);
      return { code: renderModule(compilation, file, root), map: null };
    },

    handleHotUpdate(context) {
      const file = path.resolve(context.file);
      const affected = new Set<import('vite').ModuleNode>();

      if (file.endsWith(extension)) {
        for (const module of context.server.moduleGraph.getModulesByFile(file) ?? []) {
          context.server.moduleGraph.invalidateModule(module);
          affected.add(module);
        }
        return [...affected];
      }

      const stories = storiesByDependency.get(file);
      if (stories === undefined) {
        return;
      }
      for (const story of stories) {
        for (const module of context.server.moduleGraph.getModulesByFile(story) ?? []) {
          context.server.moduleGraph.invalidateModule(module);
          affected.add(module);
        }
      }
      if (affected.size > 0) {
        context.server.ws.send({
          type: 'custom',
          event: 'crumb:story-dependency-update',
          data: { file },
        });
      }
      return [...affected];
    },
  };
}

export const crumb = crumbPlugin;
export default crumbPlugin;
