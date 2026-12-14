import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ModuleNode, ResolvedConfig, ViteDevServer } from 'vite';
import { describe, expect, it, vi } from 'vitest';

import { crumbViteConfig } from './config';
import { CrumbCompileError, crumbPlugin } from './plugin';

const workspace = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureFile = path.join(workspace, 'fixtures/lighthouse/main.crumb.md');
const fixtureSource = readFileSync(fixtureFile, 'utf8');
const extensionFile = path.join(workspace, 'fixtures/lighthouse/extensions.ts');

type Transform = (code: string, id: string) => { code: string; map: null } | null;

function pluginFor() {
  const plugin = crumbPlugin({ root: workspace });
  (plugin.configResolved as unknown as (config: ResolvedConfig) => void)({
    root: workspace,
  } as ResolvedConfig);
  return plugin;
}

function transformOf(plugin: ReturnType<typeof crumbPlugin>): Transform {
  return plugin.transform as unknown as Transform;
}

interface FakeModule {
  file: string;
}

function fakeServer(files: string[]) {
  const modules = files.map((file) => ({ file }) as FakeModule);
  const invalidateModule = vi.fn();
  const send = vi.fn();
  const server = {
    moduleGraph: {
      getModulesByFile: (file: string) =>
        new Set(modules.filter((module) => module.file === file)) as unknown as Set<ModuleNode>,
      invalidateModule,
    },
    ws: { send },
  };
  return { server: server as unknown as ViteDevServer, modules, invalidateModule, send };
}

describe('crumb Vite plugin', () => {
  it('compiles a Markdown fixture to a story module', () => {
    const plugin = pluginFor();
    const result = transformOf(plugin)(fixtureSource, fixtureFile);

    expect(result).not.toBeNull();
    const code = result?.code ?? '';
    expect(code).toContain('export default story;');
    expect(code).toContain('export const diagnostics = [];');
    expect(code).toContain('import * as __crumbExtensions from "./extensions.ts";');
    expect(code).toContain('"type":"narrate"');
    expect(code).toContain('The light has been out for three days.');
    expect(code).toContain('crumb:story-update');
  });

  it('leaves non-crumb modules alone', () => {
    const plugin = pluginFor();
    expect(transformOf(plugin)('const x = 1;', '/story/other.ts')).toBeNull();
  });

  it('omits extension imports when frontmatter has none', () => {
    const plugin = pluginFor();
    const source = [
      '---',
      'id: simple-story',
      'title: Simple Story',
      'start: start',
      '---',
      '## start',
      '::end done',
      '',
    ].join('\n');
    const code = transformOf(plugin)(source, path.join(workspace, 'story/simple.crumb.md'))?.code;

    expect(code).toContain('export default story;');
    expect(code).not.toContain('__crumbExtensions');
  });

  it('throws a diagnostic error for invalid Markdown', () => {
    const plugin = pluginFor();
    const source = [
      '---',
      'id: broken-story',
      'title: Broken',
      'start: start',
      '---',
      '## start',
      '::wait soon',
      '',
    ].join('\n');

    let error: unknown;
    try {
      transformOf(plugin)(source, path.join(workspace, 'story/broken.crumb.md'));
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(CrumbCompileError);
    const failure = error as CrumbCompileError;
    expect(failure.diagnostics[0]).toMatchObject({ code: 'CRB008', line: 7 });
    expect(failure.message).toContain('broken.crumb.md');
    expect(failure.message).toContain('CRB008');
  });

  it('invalidates the compiled module when Markdown changes', () => {
    const plugin = pluginFor();
    transformOf(plugin)(fixtureSource, fixtureFile);
    const { server, modules, invalidateModule } = fakeServer([fixtureFile]);

    const result = plugin.handleHotUpdate?.({
      file: fixtureFile,
      timestamp: 0,
      modules: modules as unknown as ModuleNode[],
      read: () => fixtureSource,
      server,
    } as never) as ModuleNode[] | undefined;

    expect(invalidateModule).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
  });

  it('invalidates stories that import a changed extensions module', () => {
    const plugin = pluginFor();
    transformOf(plugin)(fixtureSource, fixtureFile);
    const { server, invalidateModule, send } = fakeServer([fixtureFile]);

    const result = plugin.handleHotUpdate?.({
      file: extensionFile,
      timestamp: 0,
      modules: [],
      read: () => '',
      server,
    } as never) as ModuleNode[] | undefined;

    expect(invalidateModule).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'custom', event: 'crumb:story-dependency-update' }),
    );
  });

  it('provides a Vite config helper with the plugin', () => {
    const config = crumbViteConfig({ root: workspace });
    expect(config.root).toBe(workspace);
    expect(config.plugins).toHaveLength(1);
  });
});
