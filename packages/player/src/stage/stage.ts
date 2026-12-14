import type { PresentationMode, StageState } from '@crumb/core';

import { createSpriteLayer, spriteSummary } from './sprites';
import { detectMotionMode, type MotionMode } from './transitions';

export interface StageOptions {
  theme: PresentationMode;
  /** Override motion detection. Primarily useful for tests and previews. */
  reducedMotion?: boolean;
  /** Map a background asset id to an image URL. */
  resolveBackground?: (asset: string) => string;
}

export interface StageView {
  readonly element: HTMLElement;
  render(stage: StageState): void;
  destroy(): void;
}

/**
 * Background and sprite layers. Reader mode still reports the background asset
 * but never creates sprites, keeping the prose presentation unobstructed.
 */
export function createStage(options: StageOptions): StageView {
  const theme = options.theme;
  const motion: MotionMode =
    options.reducedMotion === undefined
      ? detectMotionMode()
      : options.reducedMotion
        ? 'reduced'
        : 'full';

  const element = document.createElement('div');
  element.className = 'crumb-stage';
  element.dataset.crumbStage = 'true';
  element.dataset.theme = theme;
  element.dataset.motion = motion;
  element.setAttribute('aria-hidden', 'true');

  const background = document.createElement('div');
  background.className = 'crumb-stage-background';
  background.dataset.crumbStageBackground = 'true';

  const sprites = createSpriteLayer();
  sprites.element.hidden = theme === 'reader';

  element.append(background, sprites.element);

  function render(stage: StageState): void {
    const asset = stage.background ?? '';
    background.dataset.asset = asset;
    element.dataset.background = asset;
    element.dataset.music = stage.music?.asset ?? '';
    element.dataset.musicLoop = stage.music?.loop ? 'true' : 'false';

    const url = asset.length > 0 ? options.resolveBackground?.(asset) : undefined;
    background.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : '';

    const visibleSprites = theme === 'reader' ? {} : stage.sprites;
    sprites.render(visibleSprites);
    element.dataset.sprites = spriteSummary(visibleSprites);
  }

  function destroy(): void {
    sprites.destroy();
    background.remove();
    element.remove();
  }

  return { element, render, destroy };
}
