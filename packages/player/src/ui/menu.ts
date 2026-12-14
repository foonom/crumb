import { createFocusTrap } from './focus-trap';

export interface MenuAction {
  id: string;
  label: string;
  onSelect(): void;
  disabled?: boolean;
  /** Keep the menu open after selecting (for panels that replace the content). */
  keepOpen?: boolean;
}

export interface MenuOptions {
  label?: string;
  actions: readonly MenuAction[];
  content?: HTMLElement;
  onClose?(): void;
}

export interface Menu {
  readonly element: HTMLElement;
  readonly open: boolean;
  openMenu(): void;
  close(): void;
  setContent(content: HTMLElement | null): void;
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

let nextMenuId = 1;

/**
 * Bottom-sheet player menu. On small screens it docks to the bottom edge; on
 * desktop it centers as a compact dialog. Focus stays inside until it closes.
 */
export function createMenu(options: MenuOptions): Menu {
  const menuId = nextMenuId;
  nextMenuId += 1;

  const overlay = element('div', 'crumb-menu');
  overlay.dataset.crumbMenu = 'true';
  overlay.hidden = true;

  const sheet = element('section', 'crumb-menu-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  const titleId = `crumb-menu-title-${menuId}`;
  sheet.setAttribute('aria-labelledby', titleId);

  const header = element('div', 'crumb-menu-header');
  const title = element('h2', 'crumb-menu-title');
  title.id = titleId;
  title.textContent = options.label ?? 'Menu';
  const closeButton = element('button', 'crumb-button crumb-menu-close');
  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  header.append(title, closeButton);

  const content = element('div', 'crumb-menu-content');
  if (options.content) {
    content.append(options.content);
  }

  const actions = element('div', 'crumb-menu-actions');
  const actionButtons: HTMLButtonElement[] = [];

  for (const action of options.actions) {
    const button = element('button', 'crumb-button crumb-menu-action');
    button.type = 'button';
    button.dataset.crumbMenuAction = action.id;
    button.textContent = action.label;
    button.disabled = action.disabled ?? false;
    button.addEventListener('click', () => {
      if (destroyed) {
        return;
      }
      if (!action.keepOpen) {
        close();
      }
      action.onSelect();
    });
    actionButtons.push(button);
    actions.append(button);
  }

  sheet.append(header, content, actions);
  overlay.append(sheet);

  const trap = createFocusTrap(sheet);
  let destroyed = false;

  function close(): void {
    if (overlay.hidden) {
      return;
    }
    overlay.hidden = true;
    trap.deactivate();
    options.onClose?.();
  }

  function openMenu(): void {
    if (destroyed || !overlay.hidden) {
      return;
    }
    overlay.hidden = false;
    const initial = actionButtons.find((button) => !button.disabled) ?? closeButton;
    trap.activate(initial);
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  function handleClick(event: Event): void {
    if (event.target === overlay) {
      close();
    }
  }

  function setContent(next: HTMLElement | null): void {
    content.replaceChildren(...(next ? [next] : []));
  }

  closeButton.addEventListener('click', close);
  overlay.addEventListener('keydown', handleKeydown);
  overlay.addEventListener('click', handleClick);

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    closeButton.removeEventListener('click', close);
    overlay.removeEventListener('keydown', handleKeydown);
    overlay.removeEventListener('click', handleClick);
    trap.deactivate();
    overlay.remove();
  }

  return {
    element: overlay,
    get open() {
      return !overlay.hidden;
    },
    openMenu,
    close,
    setContent,
    destroy,
  };
}
