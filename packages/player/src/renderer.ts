import type {
  BacklogEntry,
  CharacterDef,
  Presentation,
  PresentedChoiceOption,
  SessionSnapshot,
  StageState,
  TextSpeed,
} from '@crumb/core';

import { createChoices } from './ui/choices';
import { createDialogue } from './ui/dialogue';

export interface RendererHandlers {
  onAdvance(): void;
  onChoose(index: number): void;
}

export interface RendererOptions extends RendererHandlers {
  mount: HTMLElement;
  theme: 'vn' | 'reader';
  characters?: Record<string, CharacterDef>;
  textSpeed?: TextSpeed;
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

function stageSprites(stage: StageState): string {
  return Object.entries(stage.sprites)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([character, sprite]) =>
      [character, sprite.position, sprite.expression].filter(Boolean).join(':'),
    )
    .join(',');
}

export function createDomRenderer(options: RendererOptions): PlayerRenderer {
  const { mount, theme, characters = {} } = options;
  let destroyed = false;

  const dialogueView = createDialogue({
    characters,
    ...(options.textSpeed === undefined ? {} : { textSpeed: options.textSpeed }),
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

  const stage = element('div', 'crumb-stage');
  stage.dataset.crumbStage = 'true';
  stage.setAttribute('aria-hidden', 'true');
  const stageBackground = element('div', 'crumb-stage-background');
  const stageSpritesLayer = element('div', 'crumb-stage-sprites');
  stage.append(stageBackground, stageSpritesLayer);

  const content = element('div', 'crumb-content');

  const backlog = element('section', 'crumb-backlog');
  backlog.dataset.crumbBacklog = 'true';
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

  content.append(backlog, dialogue, choices, advance);
  root.append(stage, content, modal);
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
    stage.dataset.background = stageState.background ?? '';
    stage.dataset.music = stageState.music?.asset ?? '';
    stage.dataset.musicLoop = stageState.music?.loop ? 'true' : 'false';
    stage.dataset.sprites = stageSprites(stageState);
    stageBackground.dataset.asset = stageState.background ?? '';
    stageSpritesLayer.replaceChildren(
      ...Object.entries(stageState.sprites).map(([character, sprite]) => {
        const node = element('div', 'crumb-sprite');
        node.dataset.character = character;
        node.dataset.position = sprite.position;
        if (sprite.expression) {
          node.dataset.expression = sprite.expression;
        }
        return node;
      }),
    );
  }

  function renderBacklog(entries: readonly BacklogEntry[]): void {
    const list = element('ol', 'crumb-backlog-list');
    for (const entry of entries) {
      const item = element('li', 'crumb-backlog-entry');
      item.dataset.kind = entry.kind;
      const label = entry.speaker ? `${entry.speaker}: ` : '';
      item.textContent = `${label}${entry.text}`;
      list.append(item);
    }
    backlog.replaceChildren(list);
  }

  function openModal(modalContent: HTMLElement): void {
    modalBody.replaceChildren(modalContent);
    modal.hidden = false;
  }

  function closeModal(): void {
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
    dialogueView.destroy();
    choicesView.destroy();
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
    openModal,
    closeModal,
    destroy,
  };
}
