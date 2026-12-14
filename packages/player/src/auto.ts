import type { SessionSnapshot } from '@crumb/core';

export type AdvanceMode = 'off' | 'auto' | 'skip';

export interface AutoAdvanceOptions {
  advance(): void;
  /** Auto-mode delay in milliseconds. Defaults to 1500. */
  getDelayMs?: () => number;
  /** Complete an in-progress text reveal (used by skip-read). */
  completeReveal?: () => void;
  /** Called when skip-read encounters text the reader has not seen. */
  onSkipStop?: () => void;
}

export interface AutoAdvanceController {
  readonly mode: AdvanceMode;
  setMode(mode: AdvanceMode): void;
  render(snapshot: SessionSnapshot): void;
  revealComplete(): void;
  destroy(): void;
}

function isText(presentation: SessionSnapshot['current']): boolean {
  return presentation?.kind === 'narrate' || presentation?.kind === 'say';
}

/**
 * Owns auto-advance and skip-read timing. It never advances on choices or
 * endings, and skip-read stops as soon as it reaches unread text.
 */
export function createAutoAdvance(options: AutoAdvanceOptions): AutoAdvanceController {
  let mode: AdvanceMode = 'off';
  let current: SessionSnapshot['current'] = null;
  let completedId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  function cancel(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function schedule(delayMs: number): void {
    if (destroyed || !current) {
      return;
    }
    cancel();
    const id = current.id;
    timer = setTimeout(
      () => {
        timer = undefined;
        if (destroyed || current?.id !== id) {
          return;
        }
        options.advance();
      },
      Math.max(0, delayMs),
    );
  }

  function stopSkip(): void {
    if (mode !== 'skip') {
      return;
    }
    mode = 'off';
    cancel();
    options.onSkipStop?.();
  }

  function scheduleWhenReady(): void {
    if (!current || !isText(current)) {
      return;
    }
    if (mode === 'auto') {
      if (completedId === current.id) {
        schedule(options.getDelayMs?.() ?? 1500);
      }
      return;
    }
    if (mode === 'skip') {
      if (current.seen !== true) {
        stopSkip();
        return;
      }
      if (completedId !== current.id) {
        options.completeReveal?.();
      }
      schedule(0);
    }
  }

  function setMode(next: AdvanceMode): void {
    if (destroyed || mode === next) {
      return;
    }
    mode = next;
    cancel();
    if (next === 'off') {
      return;
    }
    scheduleWhenReady();
  }

  function render(snapshot: SessionSnapshot): void {
    if (destroyed) {
      return;
    }
    current = snapshot.current;
    completedId = null;
    cancel();
    if (!isText(current)) {
      return;
    }
    scheduleWhenReady();
  }

  function revealComplete(): void {
    const presentation = current;
    if (destroyed || !presentation || !isText(presentation)) {
      return;
    }
    completedId = presentation.id;
    if (mode !== 'off') {
      schedule(mode === 'skip' ? 0 : (options.getDelayMs?.() ?? 1500));
    }
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    cancel();
    current = null;
    completedId = null;
  }

  return {
    get mode() {
      return mode;
    },
    setMode,
    render,
    revealComplete,
    destroy,
  };
}
