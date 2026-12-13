// @vitest-environment happy-dom

import { choose, defineStory, end, narrate, say } from '@crumb/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPlayer } from '../player';

const LONG_LINE = 'The lighthouse beam sweeps slowly across the black water.';

function makeStory() {
  return defineStory({
    id: 'dialogue-story',
    title: 'Dialogue Story',
    start: 'start',
    characters: { mara: { name: 'Mara' } },
    scenes: {
      start: [
        narrate(LONG_LINE),
        say('mara', 'You came back.'),
        choose([
          { text: 'Climb the stairs', to: 'ending' },
          { text: 'Ask about the light', to: 'ending' },
        ]),
      ],
      ending: [end('done')],
    },
  });
}

function setup(config: Parameters<typeof createPlayer>[0]['config'] = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const player = createPlayer({ story: makeStory(), mount, seed: 1, config });
  return { mount, player };
}

function query<T extends Element>(mount: HTMLElement, selector: string): T {
  const node = mount.querySelector<T>(selector);
  if (!node) {
    throw new Error(`Missing element: ${selector}`);
  }
  return node;
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('text reveal', () => {
  it('reveals text over time, completes on advance, then advances the session', () => {
    vi.useFakeTimers();
    const { mount, player } = setup({ textSpeed: 'slow' });
    const text = query<HTMLElement>(mount, '[data-crumb-text]');
    const advance = query<HTMLButtonElement>(mount, '[data-crumb-advance]');

    expect(text.textContent).toBe('');
    vi.advanceTimersByTime(90);
    const partial = text.textContent ?? '';
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(LONG_LINE.length);

    advance.click();
    expect(text.textContent).toBe(LONG_LINE);
    expect(player.session.current).toMatchObject({ kind: 'narrate', text: LONG_LINE });

    advance.click();
    expect(player.session.current).toMatchObject({ kind: 'say', speaker: 'mara' });
    expect(query<HTMLElement>(mount, '[data-crumb-speaker]').textContent).toBe('Mara');
  });

  it('reveals instantly when configured', () => {
    const { mount } = setup({ textSpeed: 'instant' });
    expect(query<HTMLElement>(mount, '[data-crumb-text]').textContent).toBe(LONG_LINE);
  });

  it('clears reveal timers on unmount', () => {
    vi.useFakeTimers();
    const { player } = setup({ textSpeed: 'slow' });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    player.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('choices', () => {
  it('renders accessible choice buttons and supports arrow/enter navigation', () => {
    const { mount, player } = setup({ textSpeed: 'instant' });
    const advance = query<HTMLButtonElement>(mount, '[data-crumb-advance]');
    advance.click();
    advance.click();

    const group = query<HTMLElement>(mount, '[data-crumb-choices]');
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Choices');
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Climb the stairs',
      'Ask about the light',
    ]);
    expect(document.activeElement).toBe(buttons[0]);

    buttons[0]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(buttons[1]);

    buttons[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(player.session.current).toMatchObject({ kind: 'end', endingId: 'done' });
  });

  it('skips disabled options during keyboard navigation', () => {
    const story = defineStory({
      id: 'disabled-choice',
      title: 'Disabled Choice',
      start: 'start',
      player: { showUnavailableChoices: true },
      vars: { allowed: false },
      scenes: {
        start: [
          choose([
            {
              text: 'Locked',
              to: 'ending',
              when: { type: 'variable', name: 'allowed' },
            },
            { text: 'Open', to: 'ending' },
          ]),
        ],
        ending: [end('done')],
      },
    });
    const mount = document.createElement('div');
    document.body.append(mount);
    createPlayer({ story, mount, seed: 1, config: { textSpeed: 'instant' } });
    const buttons = [...mount.querySelectorAll<HTMLButtonElement>('[data-choice-index]')];
    expect(buttons[0]?.disabled).toBe(true);
    expect(document.activeElement).toBe(buttons[1]);
    buttons[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(buttons[1]);
  });
});
