// @vitest-environment happy-dom

import {
  bg,
  choose,
  createMemoryProgressStore,
  createMemorySaveStore,
  custom,
  defineStory,
  end,
  music,
  narrate,
  say,
  sfx,
} from '@crumb/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AudioTrack, createAudioManager } from './audio';
import { createPlayer } from './player';
import { createMemorySettingsStore } from './settings';

function makeStory() {
  return defineStory({
    id: 'player-story',
    title: 'Player Story',
    start: 'start',
    characters: { mara: { name: 'Mara' } },
    scenes: {
      start: [
        narrate('The light has been out for three days.'),
        say('mara', 'You came.'),
        choose([
          { text: 'Climb the stairs', to: 'ending' },
          { text: 'Wait', to: 'ending' },
        ]),
      ],
      ending: [end('done')],
    },
  });
}

function setup() {
  const mount = document.createElement('div');
  document.body.append(mount);
  const player = createPlayer({
    story: makeStory(),
    mount,
    seed: 3,
    config: { textSpeed: 'instant' },
  });
  return { mount, player };
}

function text(mount: HTMLElement): string {
  return mount.querySelector('[data-crumb-text]')?.textContent ?? '';
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('player shell', () => {
  it('mounts, renders narration, advances, and reaches a choice', () => {
    const { mount, player } = setup();
    expect(mount.dataset.crumbMounted).toBe('true');
    expect(text(mount)).toContain('The light has been out for three days.');
    expect(mount.querySelector('[data-crumb-speaker]')?.hasAttribute('hidden')).toBe(true);

    const advance = mount.querySelector<HTMLButtonElement>('[data-crumb-advance]');
    expect(advance).not.toBeNull();
    advance?.click();

    expect(text(mount)).toContain('You came.');
    expect(mount.querySelector('[data-crumb-speaker]')?.textContent).toBe('Mara');
    expect(mount.querySelector('[data-crumb-speaker]')?.hasAttribute('hidden')).toBe(false);

    advance?.click();
    const options = [...mount.querySelectorAll<HTMLButtonElement>('[data-choice-index]')];
    expect(options.map((option) => option.textContent)).toEqual(['Climb the stairs', 'Wait']);
    expect(mount.querySelector('[data-crumb-advance]')?.hasAttribute('hidden')).toBe(true);

    options[0]?.click();
    expect(mount.querySelector('[data-crumb-ending]')?.textContent).toContain('done');
    expect(player.session.current).toMatchObject({ kind: 'end', endingId: 'done' });
  });

  it('renders stage state and exposes renderer surfaces', () => {
    const { mount, player } = setup();
    player.renderer.renderStage({
      background: 'lighthouse',
      music: { asset: 'wind', loop: true },
      sprites: { mara: { position: 'left', expression: 'worried' } },
    });
    expect(mount.querySelector('[data-crumb-stage]')?.getAttribute('data-background')).toBe(
      'lighthouse',
    );
    expect(mount.querySelector('[data-crumb-stage]')?.getAttribute('data-music')).toBe('wind');
    expect(mount.querySelector('[data-crumb-stage]')?.getAttribute('data-sprites')).toBe(
      'mara:left:worried',
    );

    const modal = document.createElement('p');
    modal.textContent = 'Paused';
    player.renderer.openModal(modal);
    expect(mount.querySelector('[data-crumb-modal]')?.textContent).toContain('Paused');
    player.renderer.closeModal();
    expect(mount.querySelector('[data-crumb-modal]')?.hasAttribute('hidden')).toBe(true);
  });

  it('unmounts cleanly and removes listeners', () => {
    const { mount, player } = setup();
    const advance = mount.querySelector<HTMLButtonElement>('[data-crumb-advance]');
    const spy = vi.spyOn(player.session, 'advance');

    player.unmount();
    expect(mount.childElementCount).toBe(0);
    expect(advance?.isConnected).toBe(false);

    advance?.click();
    expect(spy).not.toHaveBeenCalled();
    expect(() => player.unmount()).not.toThrow();
  });
});

class FakeAudio implements AudioTrack {
  src: string;
  loop = false;
  volume = 1;
  currentTime = 0;
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  constructor(src: string) {
    this.src = src;
  }
}

describe('player observation', () => {
  it('notifies subscribers for session updates and after a load', () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'observe-story',
        title: 'Observe Story',
        start: 'start',
        scenes: {
          start: [narrate('One.'), choose([{ text: 'Next', to: 'ending' }])],
          ending: [end('done')],
        },
      }),
      mount,
      config: { textSpeed: 'instant' },
    });

    const seen: Array<string | undefined> = [];
    const unsubscribe = player.subscribe((snapshot) => {
      seen.push(
        snapshot.current?.kind === 'narrate' ? snapshot.current.text : snapshot.current?.kind,
      );
    });
    expect(seen).toEqual([]);

    const atNarration = player.serialize();
    player.session.advance();
    expect(seen).toEqual(['choice']);

    player.load(atNarration);
    expect(seen).toEqual(['choice', 'One.']);

    unsubscribe();
    player.session.advance();
    expect(seen).toEqual(['choice', 'One.']);
    player.unmount();
  });

  it('refreshes the renderer with the live snapshot', () => {
    const { player } = setup();
    const render = vi.spyOn(player.renderer, 'render');
    const current = player.session.current;

    player.refresh();
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0].current).toEqual(current);
    expect(player.session.current).toEqual(current);
    player.unmount();
  });
});

describe('player custom components', () => {
  it('mounts a component with live vars and advances when it calls done', () => {
    const destroyed = vi.fn();
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'component-story',
        title: 'Component Story',
        start: 'start',
        vars: { gold: 3 },
        components: {
          shop: {
            render(props, ctx) {
              const element = document.createElement('section');
              element.textContent = `Gold ${String(ctx.vars.gold)} ${JSON.stringify(props)}`;
              const done = document.createElement('button');
              done.textContent = 'Leave';
              done.addEventListener('click', () => {
                ctx.vars.gold = 5;
                ctx.done();
              });
              element.append(done);
              return { element, destroy: destroyed };
            },
          },
        },
        scenes: {
          start: [custom('shop', { mode: 'buy' }), narrate('After.'), end('done')],
        },
      }),
      mount,
      config: { textSpeed: 'instant' },
    });

    const host = mount.querySelector<HTMLElement>('[data-crumb-component]');
    expect(host?.hidden).toBe(false);
    expect(host?.textContent).toContain('Gold 3');
    expect(host?.textContent).toContain('"mode":"buy"');
    expect(mount.querySelector('[data-crumb-advance]')?.hasAttribute('hidden')).toBe(true);
    expect(mount.querySelector('[data-crumb-root]')?.getAttribute('data-kind')).toBe('component');

    [...(host?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Leave')
      ?.click();
    expect(player.session.state.vars.gold).toBe(5);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'After.' });
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(host?.hidden).toBe(true);
    player.unmount();
  });

  it('shows a recovery panel and continues for unknown components', () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'missing-component-story',
        title: 'Missing Component Story',
        start: 'start',
        scenes: { start: [custom('missing'), narrate('After.'), end('done')] },
      }),
      mount,
      config: { textSpeed: 'instant' },
    });

    const host = mount.querySelector<HTMLElement>('[data-crumb-component]');
    expect(host?.hidden).toBe(false);
    expect(host?.textContent).toContain('Custom component unavailable');
    expect(host?.textContent).toContain('missing');
    const advance = mount.querySelector<HTMLButtonElement>('[data-crumb-advance]');
    expect(advance?.hasAttribute('hidden')).toBe(false);
    advance?.click();
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'After.' });
    player.unmount();
  });
});

describe('player audio and settings', () => {
  function audioSetup() {
    const tracks: FakeAudio[] = [];
    const audio = createAudioManager({
      createTrack(src) {
        const track = new FakeAudio(src);
        tracks.push(track);
        return track;
      },
    });
    return { audio, tracks };
  }

  it('resolves background, music, and sfx asset ids to URLs', () => {
    const tracks: FakeAudio[] = [];
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'asset-story',
        title: 'Asset Story',
        start: 'start',
        scenes: {
          start: [bg('tower'), music('storm'), sfx('bell'), narrate('Listen.'), end('done')],
        },
      }),
      mount,
      resolveAsset: (asset) => `/assets/${asset}.png`,
      audioOptions: {
        createTrack(src) {
          const track = new FakeAudio(src);
          tracks.push(track);
          return track;
        },
      },
    });

    expect(tracks.map((track) => track.src)).toEqual(['/assets/storm.png', '/assets/bell.png']);
    expect(
      mount.querySelector<HTMLElement>('[data-crumb-stage-background]')?.style.backgroundImage,
    ).toContain('url("/assets/tower.png")');
    player.unmount();
  });

  it('plays story music and sfx, then unlocks music on the first gesture', () => {
    const { audio, tracks } = audioSetup();
    const story = defineStory({
      id: 'audio-story',
      title: 'Audio Story',
      start: 'start',
      scenes: { start: [music('theme'), sfx('door'), narrate('Listen.'), end('done')] },
    });
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({ story, mount, audio });

    expect(tracks[0]).toMatchObject({ src: 'theme', loop: true });
    expect(tracks[0]?.play).not.toHaveBeenCalled();
    expect(tracks[1]).toMatchObject({ src: 'door', loop: false });
    expect(tracks[1]?.play).toHaveBeenCalledTimes(1);

    player.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(audio.unlocked).toBe(true);
    expect(tracks[0]?.play).toHaveBeenCalledTimes(1);
    player.unmount();
  });

  it('auto-advances after the configured delay', () => {
    vi.useFakeTimers();
    const { audio } = audioSetup();
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'auto-player',
        title: 'Auto Player',
        start: 'start',
        scenes: { start: [narrate('One.'), narrate('Two.'), end('done')] },
      }),
      mount,
      audio,
      config: { textSpeed: 'instant' },
    });

    player.setAutoMode('auto');
    expect(player.autoMode).toBe('auto');
    vi.advanceTimersByTime(1499);
    expect(player.session.current).toMatchObject({ text: 'One.' });
    vi.advanceTimersByTime(1);
    expect(player.session.current).toMatchObject({ text: 'Two.' });
    player.unmount();
  });

  it('skips only text the reader has already seen', () => {
    vi.useFakeTimers();
    const { audio } = audioSetup();
    const progress = createMemoryProgressStore(['text:start:0']);
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: defineStory({
        id: 'skip-player',
        title: 'Skip Player',
        start: 'start',
        scenes: { start: [narrate('Read.'), narrate('New.'), end('done')] },
      }),
      mount,
      audio,
      progressStore: progress,
      config: { textSpeed: 'instant' },
    });

    player.setAutoMode('skip');
    expect(player.settings.settings.skipRead).toBe(true);
    vi.advanceTimersByTime(0);
    expect(player.session.current).toMatchObject({ text: 'New.' });
    expect(player.settings.settings.skipRead).toBe(false);
    expect(player.autoMode).toBe('off');
    player.unmount();
  });

  it('persists settings across player instances', () => {
    const store = createMemorySettingsStore();
    const mount = document.createElement('div');
    document.body.append(mount);
    const base = {
      story: makeStory(),
      mount,
      audio: audioSetup().audio,
      settingsStore: store,
    };
    const first = createPlayer(base);
    first.settings.update({ textSpeed: 'slow', musicVolume: 0.2 });
    first.unmount();

    const second = createPlayer(base);
    expect(second.settings.settings.textSpeed).toBe('slow');
    expect(second.settings.settings.musicVolume).toBe(0.2);
    second.unmount();
  });
});

describe('player save, load, and autosave', () => {
  function branchStory() {
    return defineStory({
      id: 'branch-story',
      title: 'Branch Story',
      start: 'start',
      scenes: {
        start: [
          choose([
            { text: 'Left', to: 'left' },
            { text: 'Right', to: 'right' },
          ]),
        ],
        left: [narrate('Left.'), end('left-end')],
        right: [narrate('Right.'), end('right-end')],
      },
    });
  }

  function create(config: { autosave?: boolean } = {}) {
    const saveStore = createMemorySaveStore();
    const mount = document.createElement('div');
    document.body.append(mount);
    const player = createPlayer({
      story: branchStory(),
      mount,
      saveStore,
      config: { textSpeed: 'instant' },
      ...(config.autosave === undefined ? {} : { autosave: config.autosave }),
    });
    return { player, saveStore };
  }

  it('loads a manual save into the live player and leaves the slot untouched', async () => {
    const { player, saveStore } = create({ autosave: false });
    await player.saveSlot('slot-1');
    const saved = await saveStore.read('slot-1');

    player.session.choose(0);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Left.' });

    expect(await player.loadSlot('slot-1')).toBe(true);
    expect(player.session.current).toMatchObject({ kind: 'choice' });
    expect(player.element.querySelectorAll('[data-choice-index]')).toHaveLength(2);

    player.session.choose(1);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: 'Right.' });
    expect(await saveStore.read('slot-1')).toEqual(saved);
    player.unmount();
  });

  it('returns false for a missing slot and rejects corrupt data on load', async () => {
    const { player, saveStore } = create({ autosave: false });
    expect(await player.loadSlot('missing')).toBe(false);

    const save = player.serialize();
    save.state.scene = 'missing-scene';
    await saveStore.write('broken', save);
    expect(() => player.load(save)).toThrow('Cannot load save');
    player.unmount();
  });

  it('autosaves choices and follows a rewind, while manual saves stay put', async () => {
    const saveStore = createMemorySaveStore();
    const mount = document.createElement('div');
    document.body.append(mount);
    const story = defineStory({
      id: 'autosave-story',
      title: 'Autosave Story',
      start: 'start',
      scenes: {
        start: [choose([{ text: 'Next', to: 'second' }])],
        second: [narrate('Second.'), choose([{ text: 'End', to: 'ending' }])],
        ending: [end('done')],
      },
    });
    const player = createPlayer({
      story,
      mount,
      saveStore,
      config: { textSpeed: 'instant' },
    });

    await vi.waitFor(async () => {
      expect((await saveStore.read(player.autosaveId))?.timeline).toHaveLength(1);
    });
    player.session.choose(0);
    player.session.advance();
    expect(player.session.current).toMatchObject({ kind: 'choice' });
    const firstTimelineId = player.session.timeline[0]?.id as number;

    await vi.waitFor(async () => {
      expect((await saveStore.read(player.autosaveId))?.timeline).toHaveLength(2);
    });
    await player.saveSlot('slot-1');
    const manual = await saveStore.read('slot-1');

    player.rewindTo(firstTimelineId);
    expect(player.session.timeline).toHaveLength(1);
    await vi.waitFor(async () => {
      expect((await saveStore.read(player.autosaveId))?.timeline).toHaveLength(1);
    });
    expect(await saveStore.read('slot-1')).toEqual(manual);
    player.unmount();
  });
});

describe('player rewind UI', () => {
  it('asks for confirmation from the backlog and rewinds on confirm', () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const saveStore = createMemorySaveStore();
    const player = createPlayer({
      story: defineStory({
        id: 'rewind-ui-story',
        title: 'Rewind UI Story',
        start: 'start',
        scenes: {
          start: [choose([{ text: 'Next', to: 'second' }])],
          second: [narrate('Second.'), choose([{ text: 'End', to: 'ending' }])],
          ending: [end('done')],
        },
      }),
      mount,
      saveStore,
      config: { textSpeed: 'instant' },
    });

    player.session.choose(0);
    player.session.advance();
    expect(player.session.current).toMatchObject({ kind: 'choice' });
    const firstTimelineId = player.session.timeline[0]?.id as number;

    player.renderer.openBacklog();
    const rewindButton = player.element.querySelector<HTMLButtonElement>(
      `[data-rewind-id="${firstTimelineId}"]`,
    );
    expect(rewindButton).not.toBeNull();
    rewindButton?.click();

    const dialog = player.element.querySelector('[data-crumb-rewind-dialog]');
    expect(dialog).not.toBeNull();
    player.element.querySelector<HTMLButtonElement>('.crumb-rewind-confirm')?.click();

    expect(player.session.current).toMatchObject({ kind: 'choice' });
    expect(player.session.timeline).toHaveLength(1);
    expect(player.element.querySelector('[data-crumb-modal]')?.hasAttribute('hidden')).toBe(true);
    player.unmount();
  });
});

describe('player menu and accessibility', () => {
  it('opens the menu, save menu, and backlog from the player surface', async () => {
    const { mount } = setup();
    const menuButton = mount.querySelector<HTMLButtonElement>('[data-crumb-menu-button]');
    expect(menuButton).not.toBeNull();
    expect(menuButton?.hidden).toBe(false);
    menuButton?.focus();
    menuButton?.click();

    const menu = mount.querySelector<HTMLElement>('[data-crumb-menu]');
    expect(menu?.hidden).toBe(false);
    expect(document.activeElement?.textContent).toBe('Save / Load');

    mount.querySelector<HTMLButtonElement>('[data-crumb-menu-action="save"]')?.click();
    expect(menu?.hidden).toBe(true);
    expect(mount.querySelector('[data-crumb-save-menu]')).not.toBeNull();
    expect(mount.querySelector('[data-crumb-modal]')?.hasAttribute('hidden')).toBe(false);

    mount.querySelector<HTMLButtonElement>('.crumb-save-menu-close')?.click();
    expect(mount.querySelector('[data-crumb-modal]')?.hasAttribute('hidden')).toBe(true);

    menuButton?.click();
    mount.querySelector<HTMLButtonElement>('[data-crumb-menu-action="backlog"]')?.click();
    expect(mount.querySelector('[data-crumb-backlog]')?.hasAttribute('hidden')).toBe(false);
    mount.querySelector<HTMLButtonElement>('.crumb-backlog-close')?.click();
    expect(mount.querySelector('[data-crumb-backlog]')?.hasAttribute('hidden')).toBe(true);
  });

  it('applies text scale as a CSS variable', () => {
    const { mount, player } = setup();
    player.settings.update({ textScale: 1.25 });
    expect(
      mount
        .querySelector<HTMLElement>('[data-crumb-root]')
        ?.style.getPropertyValue('--crumb-text-scale'),
    ).toBe('1.25');
  });
});

describe('modal focus trap', () => {
  it('cycles focus inside the renderer modal', () => {
    const { player } = setup();
    const content = document.createElement('div');
    const first = document.createElement('button');
    first.textContent = 'First';
    const last = document.createElement('button');
    last.textContent = 'Last';
    content.append(first, last);
    player.renderer.openModal(content);

    expect(document.activeElement).toBe(first);
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(first);

    player.renderer.closeModal();
    expect(document.activeElement).not.toBe(first);
  });
});
