import type { BacklogEntry } from '@crumb/core';

export interface BacklogOptions {
  rewindEnabled?: boolean;
  onRewind?: (timelineId: number) => void;
  onClose?(): void;
}

export interface BacklogView {
  readonly element: HTMLElement;
  render(entries: readonly BacklogEntry[]): void;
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
 * Scrollable history panel. Choice entries with a retained timeline id can be
 * rewound to when the story enables rewind.
 */
export function createBacklog(options: BacklogOptions = {}): BacklogView {
  const section = element('section', 'crumb-backlog');
  section.dataset.crumbBacklog = 'true';
  section.setAttribute('aria-label', 'Backlog');

  const heading = element('div', 'crumb-backlog-header');
  const title = element('h2', 'crumb-backlog-heading');
  title.textContent = 'Backlog';
  heading.append(title);
  if (options.onClose) {
    const close = element('button', 'crumb-button crumb-backlog-close');
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => options.onClose?.());
    heading.append(close);
  }

  const list = element('ol', 'crumb-backlog-list');
  list.dataset.crumbBacklogList = 'true';

  section.append(heading, list);
  let destroyed = false;

  function rewind(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-rewind-id]');
    if (!button || !options.rewindEnabled || button.disabled) {
      return;
    }
    const id = Number(button.dataset.rewindId);
    if (Number.isInteger(id)) {
      options.onRewind?.(id);
    }
  }

  list.addEventListener('click', rewind);

  function render(entries: readonly BacklogEntry[]): void {
    if (destroyed) {
      return;
    }
    const items: HTMLLIElement[] = [];
    for (const entry of entries) {
      const item = element('li', 'crumb-backlog-entry');
      item.dataset.kind = entry.kind;
      const label = entry.speaker ? `${entry.speaker}: ` : '';
      const text = element('span', 'crumb-backlog-text');
      text.textContent = `${label}${entry.text}`;
      item.append(text);

      if (options.rewindEnabled && entry.timelineId !== undefined) {
        const button = element('button', 'crumb-backlog-rewind');
        button.type = 'button';
        button.dataset.rewindId = String(entry.timelineId);
        button.textContent = 'Rewind';
        button.setAttribute('aria-label', `Rewind to choice: ${entry.text}`);
        item.append(button);
      }

      items.push(item);
    }
    list.replaceChildren(...items);
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    list.removeEventListener('click', rewind);
    section.remove();
  }

  return { element: section, render, destroy };
}
