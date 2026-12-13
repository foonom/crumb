import type { PresentedChoiceOption } from '@crumb/core';

export interface ChoicesOptions {
  onChoose(index: number): void;
}

export interface ChoicesView {
  readonly element: HTMLElement;
  render(options: readonly PresentedChoiceOption[]): void;
  clear(): void;
  destroy(): void;
}

function enabledButtons(group: HTMLElement): HTMLButtonElement[] {
  return [...group.querySelectorAll<HTMLButtonElement>('[data-choice-index]')].filter(
    (button) => !button.disabled,
  );
}

/**
 * Choice buttons with roving focus and arrow-key/Enter/Space navigation.
 * Disabled options stay visible but are skipped by keyboard navigation.
 */
export function createChoices(options: ChoicesOptions): ChoicesView {
  const group = document.createElement('div');
  group.className = 'crumb-choices';
  group.dataset.crumbChoices = 'true';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Choices');
  group.hidden = true;

  let destroyed = false;

  function choose(index: number): void {
    if (destroyed) {
      return;
    }
    options.onChoose(index);
  }

  function handleClick(event: Event): void {
    if (destroyed) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-choice-index]');
    if (!button || button.disabled) {
      return;
    }
    choose(Number(button.dataset.choiceIndex));
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (destroyed) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-choice-index]');
    if (!button || button.disabled) {
      return;
    }
    const buttons = enabledButtons(group);
    const current = buttons.indexOf(button);
    if (current < 0) {
      return;
    }

    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        buttons[Math.min(current + 1, buttons.length - 1)]?.focus();
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        buttons[Math.max(current - 1, 0)]?.focus();
        break;
      case 'Home':
        buttons[0]?.focus();
        break;
      case 'End':
        buttons[buttons.length - 1]?.focus();
        break;
      case 'Enter':
      case ' ':
        choose(Number(button.dataset.choiceIndex));
        break;
      default:
        handled = false;
    }

    if (handled) {
      event.preventDefault();
    }
  }

  group.addEventListener('click', handleClick);
  group.addEventListener('keydown', handleKeydown);

  function clear(): void {
    group.replaceChildren();
    group.hidden = true;
  }

  function render(choiceOptions: readonly PresentedChoiceOption[]): void {
    if (destroyed) {
      return;
    }
    clear();
    if (choiceOptions.length === 0) {
      return;
    }

    for (const [index, option] of choiceOptions.entries()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'crumb-choice';
      button.dataset.choiceIndex = String(index);
      button.textContent = option.text;
      if (option.disabled) {
        button.disabled = true;
        button.setAttribute('aria-disabled', 'true');
      }
      group.append(button);
    }

    group.hidden = false;
    enabledButtons(group)[0]?.focus();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    group.removeEventListener('click', handleClick);
    group.removeEventListener('keydown', handleKeydown);
    clear();
    group.remove();
  }

  return { element: group, render, clear, destroy };
}
