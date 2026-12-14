import type { TextSpeed } from '@crumb/core';

const MILLISECONDS_PER_CHARACTER: Record<Exclude<TextSpeed, 'instant'>, number> = {
  slow: 24,
  normal: 14,
  fast: 6,
};

export interface TextRevealOptions {
  element: HTMLElement;
  speed?: TextSpeed;
  /** Called when the full text becomes visible, including instant reveals. */
  onComplete?: () => void;
}

export interface TextReveal {
  setText(text: string, speed?: TextSpeed): void;
  setSpeed(speed: TextSpeed): void;
  /** Complete an in-progress reveal. Returns true when text was revealing. */
  complete(): boolean;
  readonly revealing: boolean;
  readonly fullText: string;
  destroy(): void;
}

/**
 * Progressive text reveal for narration and dialogue. The reveal is timer
 * based so it works without animation frames and can be cleaned up on unmount.
 */
export function createTextReveal(options: TextRevealOptions): TextReveal {
  const { element } = options;
  let speed = options.speed ?? 'normal';
  let fullText = '';
  let visibleCharacters = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  function cancelTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function finish(): void {
    const wasRevealing = visibleCharacters < fullText.length;
    cancelTimer();
    visibleCharacters = fullText.length;
    element.textContent = fullText;
    if (wasRevealing && fullText.length > 0) {
      options.onComplete?.();
    }
  }

  function tick(): void {
    timer = undefined;
    if (destroyed) {
      return;
    }
    visibleCharacters += 1;
    element.textContent = fullText.slice(0, visibleCharacters);
    if (visibleCharacters >= fullText.length) {
      return;
    }
    schedule();
  }

  function schedule(): void {
    const interval = MILLISECONDS_PER_CHARACTER[speed === 'instant' ? 'fast' : speed];
    timer = setTimeout(tick, interval);
  }

  function setText(text: string, nextSpeed?: TextSpeed): void {
    if (destroyed) {
      return;
    }
    cancelTimer();
    speed = nextSpeed ?? speed;
    fullText = text;
    visibleCharacters = 0;
    element.textContent = '';
    if (fullText.length === 0 || speed === 'instant') {
      finish();
      return;
    }
    schedule();
  }

  function setSpeed(nextSpeed: TextSpeed): void {
    if (destroyed) {
      return;
    }
    speed = nextSpeed;
    if (speed === 'instant' && visibleCharacters < fullText.length) {
      finish();
    }
  }

  function complete(): boolean {
    if (destroyed || visibleCharacters >= fullText.length) {
      return false;
    }
    finish();
    return true;
  }

  function destroy(): void {
    destroyed = true;
    cancelTimer();
    element.textContent = '';
  }

  return {
    setText,
    setSpeed,
    complete,
    get revealing() {
      return visibleCharacters < fullText.length;
    },
    get fullText() {
      return fullText;
    },
    destroy,
  };
}
