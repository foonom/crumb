// @vitest-environment happy-dom

import type { StageState } from '@crumb/core';
import { afterEach, describe, expect, it } from 'vitest';

import { createStage } from './stage';
import { detectMotionMode } from './transitions';

function stageState(overrides: Partial<StageState> = {}): StageState {
  return {
    background: null,
    music: null,
    sprites: {},
    ...overrides,
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('stage', () => {
  it('renders and changes the background asset', () => {
    const stage = createStage({ theme: 'vn' });
    document.body.append(stage.element);

    stage.render(stageState({ background: 'lighthouse' }));
    expect(stage.element.dataset.background).toBe('lighthouse');
    expect(
      stage.element.querySelector('[data-crumb-stage-background]')?.getAttribute('data-asset'),
    ).toBe('lighthouse');

    stage.render(stageState({ background: 'forest' }));
    expect(stage.element.dataset.background).toBe('forest');
    expect(
      stage.element.querySelector('[data-crumb-stage-background]')?.getAttribute('data-asset'),
    ).toBe('forest');
  });

  it('shows, updates, and hides sprites in their slots', () => {
    const stage = createStage({ theme: 'vn' });
    document.body.append(stage.element);

    stage.render(
      stageState({
        sprites: {
          mara: { position: 'left', expression: 'worried' },
          elias: { position: 'center' },
          keeper: { position: 'right', expression: 'calm' },
        },
      }),
    );

    const sprites = [...stage.element.querySelectorAll<HTMLElement>('[data-crumb-sprite]')];
    expect(sprites).toHaveLength(3);
    expect(sprites.map((sprite) => sprite.dataset.character)).toEqual(['elias', 'keeper', 'mara']);
    expect(sprites.map((sprite) => sprite.dataset.position)).toEqual(['center', 'right', 'left']);
    expect(stage.element.dataset.sprites).toBe('elias:center,keeper:right:calm,mara:left:worried');

    stage.render(
      stageState({
        sprites: {
          mara: { position: 'left', expression: 'relieved' },
        },
      }),
    );
    const remaining = [...stage.element.querySelectorAll<HTMLElement>('[data-crumb-sprite]')];
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.dataset.character).toBe('mara');
    expect(remaining[0]?.dataset.expression).toBe('relieved');

    stage.render(stageState());
    expect(stage.element.querySelectorAll('[data-crumb-sprite]')).toHaveLength(0);
    expect(stage.element.dataset.sprites).toBe('');
  });

  it('keeps reader mode free of sprites', () => {
    const stage = createStage({ theme: 'reader' });
    document.body.append(stage.element);

    stage.render(
      stageState({
        background: 'lighthouse',
        sprites: { mara: { position: 'left', expression: 'worried' } },
      }),
    );

    expect(stage.element.dataset.theme).toBe('reader');
    expect(stage.element.dataset.background).toBe('lighthouse');
    expect(stage.element.querySelectorAll('[data-crumb-sprite]')).toHaveLength(0);
    expect(stage.element.dataset.sprites).toBe('');
  });

  it('records music and reduced-motion preferences on the stage', () => {
    expect(detectMotionMode(() => ({ matches: true }))).toBe('reduced');
    expect(detectMotionMode(() => ({ matches: false }))).toBe('full');

    const stage = createStage({ theme: 'vn', reducedMotion: true });
    document.body.append(stage.element);
    stage.render(
      stageState({
        music: { asset: 'wind', loop: true },
      }),
    );

    expect(stage.element.dataset.motion).toBe('reduced');
    expect(stage.element.dataset.music).toBe('wind');
    expect(stage.element.dataset.musicLoop).toBe('true');
  });

  it('destroys its subtree', () => {
    const stage = createStage({ theme: 'vn' });
    document.body.append(stage.element);
    stage.destroy();
    expect(stage.element.isConnected).toBe(false);
  });
});
