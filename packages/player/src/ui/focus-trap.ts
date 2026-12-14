const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface FocusTrap {
  activate(initialFocus?: HTMLElement): void;
  deactivate(): void;
}

function focusable(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (node) => !node.hidden && node.getAttribute('aria-hidden') !== 'true',
  );
}

/**
 * Keeps Tab and Shift+Tab inside a modal surface, then restores focus to the
 * element that opened it. Escape handling belongs to the surface itself.
 */
export function createFocusTrap(container: HTMLElement): FocusTrap {
  let active = false;
  let previousFocus: HTMLElement | null = null;

  function handleKeydown(event: KeyboardEvent): void {
    if (!active || event.key !== 'Tab') {
      return;
    }
    const nodes = focusable(container);
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }

    const current = document.activeElement;
    if (event.shiftKey) {
      if (current === first || !container.contains(current)) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (current === last || !container.contains(current)) {
      event.preventDefault();
      first.focus();
    }
  }

  container.addEventListener('keydown', handleKeydown);

  function activate(initialFocus?: HTMLElement): void {
    if (active) {
      return;
    }
    active = true;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target = initialFocus ?? focusable(container)[0];
    target?.focus();
  }

  function deactivate(): void {
    if (!active) {
      return;
    }
    active = false;
    const target = previousFocus;
    previousFocus = null;
    if (target?.isConnected) {
      target.focus();
    }
  }

  return { activate, deactivate };
}
