// @vitest-environment happy-dom

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bg, choose, defineStory, end, music, narrate, sfx } from '@crumb/core';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

import { createPlayer, type Player } from '../player';
import { createPlayerInspector, type Inspector } from './inspector';

function makeStory() {
  return defineStory({
    id: 'inspector-story',
    title: 'Inspector Story',
    start: 'start',
    vars: { gold: 2, name: 'Ada' },
    scenes: {
      start: [
        bg('lighthouse'),
        music('theme'),
        sfx('bell'),
        narrate('Start.'),
        choose([
          { text: 'Left', to: 'left' },
          { text: 'Right', to: 'right' },
        ]),
      ],
      left: [narrate('Left.'), end('left-end')],
      right: [narrate('Right.'), end('right-end')],
      secret: [narrate('Secret.'), end('secret-end')],
      bad: [choose([{ text: 'Nowhere', to: 'missing' }])],
    },
  });
}

interface SetupOptions {
  rewind?: 'choices' | 'off';
  hotkey?: boolean;
  devApi?: boolean;
}

const active: Array<{ player: Player; inspector: Inspector }> = [];

function setup(options: SetupOptions = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const player = createPlayer({
    story: makeStory(),
    mount,
    autosave: false,
    seed: 1,
    config: {
      textSpeed: 'instant',
      ...(options.rewind === undefined ? {} : { rewind: options.rewind }),
    },
  });
  const inspector = createPlayerInspector(player, {
    hotkey: options.hotkey ?? false,
    devApi: options.devApi ?? false,
  });
  active.push({ player, inspector });
  return { player, inspector, mount };
}

function advanceToChoice(player: Player): void {
  while (player.session.current?.kind !== 'choice') {
    player.session.advance();
  }
}

function buttonWithText(root: ParentNode, text: string): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find(
    (candidate) => candidate.textContent === text,
  );
  if (!button) {
    throw new Error(`Missing button "${text}"`);
  }
  return button;
}

afterEach(() => {
  for (const { player, inspector } of active.splice(0)) {
    inspector.destroy();
    player.unmount();
  }
  delete window.__CRUMB__;
  document.body.replaceChildren();
});

describe('inspector overlay', () => {
  it('toggles with the button and F2, and restores focus on close', () => {
    const { inspector } = setup({ hotkey: true });
    const toggle = inspector.element.querySelector<HTMLButtonElement>(
      '[data-crumb-inspector-toggle]',
    );
    const shell = inspector.element.querySelector<HTMLElement>('[data-crumb-inspector-shell]');
    expect(toggle).not.toBeNull();
    expect(shell?.hidden).toBe(true);
    expect(inspector.open).toBe(false);

    toggle?.click();
    expect(inspector.open).toBe(true);
    expect(shell?.hidden).toBe(false);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(inspector.element.querySelector('.crumb-inspector-close'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    expect(inspector.open).toBe(false);
    expect(document.activeElement).toBe(toggle);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    expect(inspector.open).toBe(true);
    buttonWithText(inspector.element, 'Close').click();
    expect(inspector.open).toBe(false);
  });

  it('toggles with Ctrl+Shift+I but not while typing in a field', () => {
    const { inspector } = setup({ hotkey: true });
    const input = document.createElement('input');
    document.body.append(input);

    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'i',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(inspector.open).toBe(false);

    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'i',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(inspector.open).toBe(true);
  });

  it('edits, resets, exports, and imports variables', () => {
    const { player, inspector } = setup();
    inspector.openInspector();

    const input = inspector.element.querySelector<HTMLInputElement>('[data-crumb-var="gold"]');
    expect(input).not.toBeNull();
    if (input) {
      input.value = '7';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(player.session.state.vars.gold).toBe(7);

    input?.setAttribute('value', 'oops');
    if (input) {
      input.value = 'not-json';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(player.session.state.vars.gold).toBe(7);

    buttonWithText(inspector.element, 'Export state').click();
    const area = inspector.element.querySelector<HTMLTextAreaElement>('[data-crumb-state-json]');
    expect(area?.value).toContain('"gold": 7');

    if (area) {
      area.value = '{"gold": 9, "name": "Grace"}';
    }
    buttonWithText(inspector.element, 'Import state').click();
    expect(player.session.state.vars).toMatchObject({ gold: 9, name: 'Grace' });

    buttonWithText(inspector.element, 'Reset variables').click();
    expect(player.session.state.vars).toMatchObject({ gold: 2, name: 'Ada' });
  });

  it('rejects invalid imported state and clears the error after a valid import', () => {
    const { player, inspector } = setup();
    inspector.openInspector();

    const area = inspector.element.querySelector<HTMLTextAreaElement>('[data-crumb-state-json]');
    expect(area).not.toBeNull();
    if (!area) {
      return;
    }
    area.value = 'not-json';
    buttonWithText(inspector.element, 'Import state').click();
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(player.session.state.vars).toMatchObject({ gold: 2, name: 'Ada' });

    area.value = '{"gold": 5}';
    buttonWithText(inspector.element, 'Import state').click();
    expect(player.session.state.vars).toMatchObject({ gold: 5 });
    expect(
      inspector.element.querySelector('[data-crumb-state-json]')?.hasAttribute('aria-invalid'),
    ).toBe(false);
  });

  it('lists runtime errors in the console and clears them', () => {
    const { inspector } = setup();
    inspector.reportError(new Error('Choice index 9 is invalid.'));
    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="console"]')
      ?.click();

    expect(inspector.element.querySelector('[data-crumb-error]')?.textContent).toContain(
      'Choice index 9 is invalid.',
    );
    buttonWithText(inspector.element, 'Clear').click();
    expect(inspector.element.querySelector('[data-crumb-error]')).toBeNull();
  });

  it('shows the backlog', () => {
    const { player, inspector } = setup();
    advanceToChoice(player);
    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="backlog"]')
      ?.click();

    expect(inspector.element.textContent).toContain('Start.');
  });

  it('shows the scene graph, broken links, unreachable scenes, and jumps', () => {
    const { player, inspector } = setup();
    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="scenes"]')
      ?.click();

    expect(
      inspector.element.querySelector('[data-crumb-scene="start"]')?.getAttribute('data-current'),
    ).toBe('true');
    expect(
      inspector.element
        .querySelector('[data-crumb-scene="secret"]')
        ?.getAttribute('data-unreachable'),
    ).toBe('true');
    expect(
      inspector.element.querySelector('[data-crumb-broken-link="bad->missing"]'),
    ).not.toBeNull();
    expect(inspector.element.querySelector('[data-crumb-edge="left"]')).not.toBeNull();

    inspector.element.querySelector<HTMLButtonElement>('[data-crumb-jump="right"]')?.click();
    expect(player.session.state.scene).toBe('right');
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Right.' });
  });

  it('lists timeline choices and rewinds to them', () => {
    const { player, inspector } = setup();
    advanceToChoice(player);
    player.session.choose(0);
    expect(player.session.timeline).toHaveLength(1);

    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="timeline"]')
      ?.click();

    const id = player.session.timeline[0]?.id as number;
    expect(inspector.element.querySelector(`[data-crumb-timeline-id="${id}"]`)).not.toBeNull();
    inspector.element
      .querySelector<HTMLButtonElement>(`[data-crumb-timeline-rewind="${id}"]`)
      ?.click();
    expect(player.session.current).toMatchObject({ kind: 'choice' });
  });

  it('keeps the timeline read-only when rewind is off', () => {
    const { player, inspector } = setup({ rewind: 'off' });
    advanceToChoice(player);
    player.session.choose(0);

    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="timeline"]')
      ?.click();
    expect(inspector.element.textContent).toContain('Rewind is disabled');
    expect(inspector.element.querySelector('[data-crumb-timeline-rewind]')).toBeNull();
  });

  it('lists referenced assets', () => {
    const { inspector } = setup();
    inspector.openInspector();
    inspector.element
      .querySelector<HTMLButtonElement>('[data-crumb-inspector-tab="assets"]')
      ?.click();

    const assets = [...inspector.element.querySelectorAll('[data-crumb-asset]')];
    expect(assets.map((node) => node.getAttribute('data-crumb-asset'))).toEqual([
      'lighthouse',
      'theme',
      'bell',
    ]);
    expect(inspector.element.textContent).toContain('3 unique assets');
  });
});

describe('dev API', () => {
  it('drives state, choices, rewind, jumps, and saves', () => {
    const { player, inspector } = setup({ devApi: true });
    const api = window.__CRUMB__;
    expect(api).toBeDefined();
    if (!api) {
      return;
    }

    expect(api.getState().vars).toMatchObject({ gold: 2 });
    advanceToChoice(player);
    api.choose(0);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Left.' });

    const timeline = api.getTimeline();
    expect(timeline).toHaveLength(1);
    const id = timeline[0]?.id as number;
    api.rewindTo(id);
    expect(player.session.current).toMatchObject({ kind: 'choice' });

    api.choose(1);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Right.' });

    api.jump('secret');
    expect(player.session.state.scene).toBe('secret');
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Secret.' });

    expect(api.exportSave()).toMatchObject({
      formatVersion: 1,
      storyId: 'inspector-story',
    });

    api.jump('missing');
    expect(inspector.errors.at(-1)).toContain('Unknown scene "missing"');

    inspector.destroy();
    expect(window.__CRUMB__).toBeUndefined();
  });
});

describe('production bundle', () => {
  it('keeps inspector styles out of the player stylesheet', async () => {
    const styles = await readFile(join(process.cwd(), 'packages/player/src/styles.css'), 'utf8');
    expect(styles).not.toContain('crumb-inspector');

    const inspectorStyles = await readFile(
      join(process.cwd(), 'packages/player/src/inspector/inspector.css'),
      'utf8',
    );
    expect(inspectorStyles).toContain('.crumb-inspector-shell');
  });

  it('excludes inspector code and the dev API from the player entry', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'crumb-bundle-'));
    try {
      const entry = join(directory, 'entry.ts');
      await writeFile(
        entry,
        "import { createPlayer } from '@crumb/player';\nconsole.log(createPlayer);\n",
      );
      const playerEntry = join(process.cwd(), 'packages/player/src/index.ts');
      const coreEntry = join(process.cwd(), 'packages/core/src/index.ts');

      const result = await build({
        configFile: false,
        logLevel: 'silent',
        root: directory,
        resolve: {
          alias: [
            { find: '@crumb/player', replacement: playerEntry },
            { find: '@crumb/core', replacement: coreEntry },
          ],
        },
        build: {
          write: false,
          minify: true,
          lib: { entry, formats: ['es'], fileName: 'player' },
        },
      });

      const outputs = (Array.isArray(result) ? result : [result]) as Array<{
        output: Array<{ type: string; code?: string }>;
      }>;
      const code = outputs
        .flatMap((output) => output.output)
        .filter((chunk) => chunk.type === 'chunk')
        .map((chunk) => chunk.code ?? '')
        .join('\n');

      expect(code).toContain('crumb-player');
      expect(code).not.toContain('__CRUMB__');
      expect(code).not.toContain('crumb-inspector');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
