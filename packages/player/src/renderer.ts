import type {
  BacklogEntry,
  CharacterDef,
  Presentation,
  PresentedChoiceOption,
  SessionSnapshot,
  StageState,
  TextSpeed,
} from '@crumb/core';

import { createStage } from './stage/stage';
import { createBacklog } from './ui/backlog';
import { createChoices } from './ui/choices';
import { createDialogue } from './ui/dialogue';
import { createFocusTrap } from './ui/focus-trap';

export interface RendererHandlers {
  onAdvance(): void;
  onChoose(index: number): void;
  onRewind?(timelineId: number): void;
}

export interface RendererOptions extends RendererHandlers {
  mount: HTMLElement;
  theme: 'vn' | 'reader';
  characters?: Record<string, CharacterDef>;
  textSpeed?: TextSpeed;
  rewindEnabled?: boolean;
  /** Called when narration/dialogue has fully revealed. */
  onRevealComplete?: () => void;
  onMenu?: () => void;
}

/**
 * The player talks to the renderer through this boundary. A renderer never
 * owns story state; it renders snapshots and reports user intent.
 */
export interface PlayerRenderer {
  readonly element: HTMLElement;
  render(snapshot: SessionSnapshot): void;
  renderPresentation(presentation: Presentation | null): void;
  renderStage(stage: StageState): void;
  renderChoices(options: readonly PresentedChoiceOption[]): void;
  renderBacklog(entries: readonly BacklogEntry[]): void;
  openBacklog(): void;
  closeBacklog(): void;
  readonly backlogOpen: boolean;
  setTextSpeed(speed: TextSpeed): void;
  /** Complete an in-progress text reveal. Returns true when text was revealing. */
  completeReveal(): boolean;
  openModal(content: HTMLElement): void;
  closeModal(): void;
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

export function createDomRenderer(options: RendererOptions): PlayerRenderer {
  const { mount, theme, characters = {} } = options;
  let destroyed = false;

  const dialogueView = createDialogue({
    characters,
    ...(options.textSpeed === undefined ? {} : { textSpeed: options.textSpeed }),
    ...(options.onRevealComplete === undefined
      ? {}
      : { onRevealComplete: options.onRevealComplete }),
  });
  const dialogue = dialogueView.element;
  const choicesView = createChoices({
    onChoose(index) {
      options.onChoose(index);
    },
  });
  const choices = choicesView.element;

  const root = element('div', 'crumb-player');
  root.dataset.crumbRoot = 'true';
  root.dataset.theme = theme;
  root.dataset.kind = 'idle';

  const stageView = createStage({ theme });
  const stage = stageView.element;

  const content = element('div', 'crumb-content');

  const backlogView = createBacklog({
    rewindEnabled: options.rewindEnabled ?? false,
    onClose: closeBacklog,
    ...(options.onRewind === undefined ? {} : { onRewind: options.onRewind }),
  });
  const backlog = backlogView.element;
  backlog.hidden = true;

  const advance = element('button', 'crumb-advance');
  advance.type = 'button';
  advance.dataset.crumbAdvance = 'true';
  advance.setAttribute('aria-label', 'Continue');
  advance.textContent = 'Continue';

  const modal = element('div', 'crumb-modal');
  modal.dataset.crumbModal = 'true';
  modal.hidden = true;
  const modalBody = element('div', 'crumb-modal-body');
  modal.append(modalBody);
  const modalTrap = createFocusTrap(modalBody);

  function modalKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || modal.hidden) {
      return;
    }
    event.preventDefault();
    closeModal();
  }

  modal.addEventListener('keydown', modalKeydown);

  const menuButton = element('button', 'crumb-button crumb-menu-button');
  menuButton.type = 'button';
  menuButton.dataset.crumbMenuButton = 'true';
  menuButton.setAttribute('aria-label', 'Open menu');
  menuButton.setAttribute('aria-haspopup', 'dialog');
  menuButton.textContent = 'Menu';
  menuButton.hidden = options.onMenu === undefined;

  function openMenu(): void {
    options.onMenu?.();
  }
  menuButton.addEventListener('click', openMenu);

  content.append(backlog, dialogue, choices, advance);
  root.append(stage, content, modal, menuButton);
  mount.append(root);
  mount.dataset.crumbMounted = 'true';

  function advanceClick(): void {
    if (destroyed) {
      return;
    }
    if (dialogueView.completeReveal()) {
      return;
    }
    options.onAdvance();
  }

  advance.addEventListener('click', advanceClick);

  function clearChoices(): void {
    choicesView.clear();
  }

  function renderChoices(choiceOptions: readonly PresentedChoiceOption[]): void {
    choicesView.render(choiceOptions);
  }

  function renderPresentation(presentation: Presentation | null): void {
    clearChoices();
    advance.hidden = false;
    delete root.dataset.ending;
    dialogueView.render(presentation);

    if (presentation === null) {
      root.dataset.kind = 'idle';
      return;
    }

    root.dataset.kind = presentation.kind;
    if (presentation.kind === 'choice') {
      advance.hidden = true;
      renderChoices(presentation.options);
      return;
    }
    if (presentation.kind === 'end') {
      advance.hidden = true;
      root.dataset.ending = presentation.endingId;
    }
  }

  function renderStage(stageState: StageState): void {
    stageView.render(stageState);
  }

  function renderBacklog(entries: readonly BacklogEntry[]): void {
    backlogView.render(entries);
  }

  function openBacklog(): void {
    backlog.hidden = false;
  }

  function closeBacklog(): void {
    backlog.hidden = true;
  }

  function setTextSpeed(speed: TextSpeed): void {
    dialogueView.setTextSpeed(speed);
  }

  function completeReveal(): boolean {
    return dialogueView.completeReveal();
  }

  function openModal(modalContent: HTMLElement): void {
    modalBody.replaceChildren(modalContent);
    modal.hidden = false;
    modalTrap.activate();
  }

  function closeModal(): void {
    modalTrap.deactivate();
    modal.hidden = true;
    modalBody.replaceChildren();
  }

  function render(snapshot: SessionSnapshot): void {
    if (destroyed) {
      return;
    }
    renderStage(snapshot.stage);
    renderPresentation(snapshot.current);
    renderBacklog(snapshot.backlog);
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    advance.removeEventListener('click', advanceClick);
    menuButton.removeEventListener('click', openMenu);
    modal.removeEventListener('keydown', modalKeydown);
    dialogueView.destroy();
    choicesView.destroy();
    stageView.destroy();
    backlogView.destroy();
    closeModal();
    root.remove();
    delete mount.dataset.crumbMounted;
  }

  return {
    get element() {
      return root;
    },
    render,
    renderPresentation,
    renderStage,
    renderChoices,
    renderBacklog,
    openBacklog,
    closeBacklog,
    get backlogOpen() {
      return !backlog.hidden;
    },
    setTextSpeed,
    completeReveal,
    openModal,
    closeModal,
    destroy,
  };
}
