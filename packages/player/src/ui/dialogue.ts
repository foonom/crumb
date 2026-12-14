import type { CharacterDef, Presentation, TextSpeed } from '@crumb/core';

import { createTextReveal } from './text-reveal';

export interface DialogueOptions {
  characters?: Record<string, CharacterDef>;
  textSpeed?: TextSpeed;
  onRevealComplete?: () => void;
}

export interface DialogueView {
  readonly element: HTMLElement;
  render(presentation: Presentation | null): void;
  setTextSpeed(speed: TextSpeed): void;
  /** Complete an in-progress reveal. Returns true when text was revealing. */
  completeReveal(): boolean;
  readonly revealing: boolean;
  destroy(): void;
}

/**
 * Narration/dialogue panel. Owns the speaker label, revealed text, and ending
 * label, but not choices or stage presentation.
 */
export function createDialogue(options: DialogueOptions = {}): DialogueView {
  const { characters = {}, textSpeed = 'normal' } = options;

  const element = document.createElement('section');
  element.className = 'crumb-dialogue';
  element.dataset.crumbDialogue = 'true';
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');

  const speaker = document.createElement('span');
  speaker.className = 'crumb-speaker';
  speaker.dataset.crumbSpeaker = 'true';
  speaker.hidden = true;

  const text = document.createElement('p');
  text.className = 'crumb-text';
  text.dataset.crumbText = 'true';

  const ending = document.createElement('p');
  ending.className = 'crumb-ending';
  ending.dataset.crumbEnding = 'true';
  ending.hidden = true;

  element.append(speaker, text, ending);

  const reveal = createTextReveal({
    element: text,
    speed: textSpeed,
    ...(options.onRevealComplete === undefined ? {} : { onComplete: options.onRevealComplete }),
  });

  function reset(): void {
    speaker.textContent = '';
    speaker.hidden = true;
    ending.textContent = '';
    ending.hidden = true;
  }

  function render(presentation: Presentation | null): void {
    reset();
    if (presentation === null) {
      reveal.setText('');
      return;
    }

    switch (presentation.kind) {
      case 'narrate':
        reveal.setText(presentation.text);
        return;
      case 'say': {
        const character = characters[presentation.speaker];
        speaker.textContent = character?.name ?? presentation.speaker;
        speaker.hidden = false;
        reveal.setText(presentation.text);
        return;
      }
      case 'component':
        reveal.setText(`[${presentation.name}]`);
        return;
      case 'choice':
        reveal.setText('');
        return;
      case 'end':
        reveal.setText('The End');
        ending.textContent = presentation.endingId;
        ending.hidden = false;
        return;
    }
  }

  function completeReveal(): boolean {
    return reveal.complete();
  }

  function setTextSpeed(speed: TextSpeed): void {
    reveal.setSpeed(speed);
  }

  function destroy(): void {
    reveal.destroy();
    element.remove();
  }

  return {
    element,
    render,
    setTextSpeed,
    completeReveal,
    get revealing() {
      return reveal.revealing;
    },
    destroy,
  };
}
