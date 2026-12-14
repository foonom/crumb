import type { BacklogEntry } from '@crumb/core';

export interface RewindDialogOptions {
  entry: BacklogEntry;
  onConfirm(): void;
  onCancel?(): void;
}

export interface RewindDialog {
  readonly element: HTMLElement;
  focus(): void;
  close(): void;
  destroy(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  return node;
}

/**
 * Confirmation dialog shown before discarding later choices. Rewind is
 * destructive, so focus starts on Cancel.
 */
export function createRewindDialog(options: RewindDialogOptions): RewindDialog {
  const dialog = element('div', 'crumb-rewind-dialog');
  dialog.dataset.crumbRewindDialog = 'true';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const titleId = `crumb-rewind-title-${Math.random().toString(36).slice(2, 8)}`;
  dialog.setAttribute('aria-labelledby', titleId);

  const title = element('h2', 'crumb-rewind-title');
  title.id = titleId;
  title.textContent = 'Rewind to this choice?';

  const body = element('p', 'crumb-rewind-body');
  const label = options.entry.speaker ? `${options.entry.speaker}: ` : '';
  body.textContent = `${label}${options.entry.text} — later choices in this branch will be discarded.`;

  const actions = element('div', 'crumb-rewind-actions');
  const cancel = element('button', 'crumb-button crumb-rewind-cancel');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  const confirm = element('button', 'crumb-button crumb-rewind-confirm');
  confirm.type = 'button';
  confirm.textContent = 'Rewind';

  actions.append(cancel, confirm);
  dialog.append(title, body, actions);

  let destroyed = false;

  function close(): void {
    dialog.remove();
  }

  function cancelDialog(): void {
    if (destroyed) {
      return;
    }
    options.onCancel?.();
    close();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelDialog();
    }
  }

  function confirmDialog(): void {
    if (destroyed) {
      return;
    }
    options.onConfirm();
    close();
  }

  cancel.addEventListener('click', cancelDialog);
  confirm.addEventListener('click', confirmDialog);
  dialog.addEventListener('keydown', handleKeydown);

  function focus(): void {
    cancel.focus();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    cancel.removeEventListener('click', cancelDialog);
    confirm.removeEventListener('click', confirmDialog);
    dialog.removeEventListener('keydown', handleKeydown);
    dialog.remove();
  }

  return { element: dialog, focus, close, destroy };
}
