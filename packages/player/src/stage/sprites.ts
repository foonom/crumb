import type { SpriteState } from '@crumb/core';

export interface SpriteLayer {
  readonly element: HTMLElement;
  render(sprites: Record<string, SpriteState>): void;
  destroy(): void;
}

/** Stable compact description used in stage data attributes and tests. */
export function spriteSummary(sprites: Record<string, SpriteState>): string {
  return Object.entries(sprites)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([character, sprite]) =>
      [character, sprite.position, sprite.expression].filter(Boolean).join(':'),
    )
    .join(',');
}

/**
 * Sprite slots are declarative: when a character leaves the state, its node is
 * removed. Expression and position changes update the same character node.
 */
export function createSpriteLayer(): SpriteLayer {
  const element = document.createElement('div');
  element.className = 'crumb-stage-sprites';
  element.dataset.crumbStageSprites = 'true';

  function render(sprites: Record<string, SpriteState>): void {
    const nodes = Object.entries(sprites)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([character, sprite]) => {
        const node = document.createElement('div');
        node.className = 'crumb-sprite';
        node.dataset.crumbSprite = 'true';
        node.dataset.character = character;
        node.dataset.position = sprite.position;
        if (sprite.expression) {
          node.dataset.expression = sprite.expression;
        }
        return node;
      });
    element.replaceChildren(...nodes);
  }

  function destroy(): void {
    element.replaceChildren();
    element.remove();
  }

  return { element, render, destroy };
}
