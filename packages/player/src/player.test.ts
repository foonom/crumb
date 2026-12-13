// @vitest-environment happy-dom

import { choose, defineStory, end, narrate, say } from '@crumb/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPlayer } from './player';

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
