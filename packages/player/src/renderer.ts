import type {
  BacklogEntry,
  CharacterDef,
  Presentation,
  PresentedChoiceOption,
  SessionSnapshot,
  StageState,
} from '@crumb/core';

export interface RendererHandlers {
  onAdvance(): void;
  onChoose(index: number): void;
}

export interface RendererOptions extends RendererHandlers {
  mount: HTMLElement;
  theme: 'vn' | 'reader';
  characters?: Record<string, CharacterDef>;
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

  const dialogue = element('section', 'crumb-dialogue');
  dialogue.dataset.crumbDialogue = 'true';
  dialogue.setAttribute('aria-live', 'polite');
  dialogue.setAttribute('aria-atomic', 'true');
  const speaker = element('span', 'crumb-speaker');
  speaker.dataset.crumbSpeaker = 'true';
  speaker.hidden = true;
  const text = element('p', 'crumb-text');
  text.dataset.crumbText = 'true';
  const ending = element('p', 'crumb-ending');
  ending.dataset.crumbEnding = 'true';
  ending.hidden = true;
  dialogue.append(speaker, text, ending);

  const choices = element('div', 'crumb-choices');
  choices.dataset.crumbChoices = 'true';
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Choices');
  choices.hidden = true;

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
    if (!destroyed) {
      options.onAdvance();
    }
  }

  function choicesClick(event: Event): void {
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
    options.onChoose(Number(button.dataset.choiceIndex));
  }

  advance.addEventListener('click', advanceClick);
  choices.addEventListener('click', choicesClick);

  function clearChoices(): void {
    choices.replaceChildren();
    choices.hidden = true;
  }

  function renderChoices(choiceOptions: readonly PresentedChoiceOption[]): void {
    clearChoices();
    if (choiceOptions.length === 0) {
      return;
    }
    for (const [index, option] of choiceOptions.entries()) {
      const button = element('button', 'crumb-choice');
      button.type = 'button';
      button.dataset.choiceIndex = String(index);
      button.textContent = option.text;
      if (option.disabled) {
        button.disabled = true;
        button.setAttribute('aria-disabled', 'true');
      }
      choices.append(button);
    }
    choices.hidden = false;
  }

  function renderPresentation(presentation: Presentation | null): void {
    ending.hidden = true;
    ending.textContent = '';
    text.textContent = '';
    speaker.textContent = '';
    speaker.hidden = true;
    clearChoices();
    advance.hidden = false;
    delete root.dataset.ending;

    if (presentation === null) {
      root.dataset.kind = 'idle';
      return;
    }

    root.dataset.kind = presentation.kind;
    if (presentation.kind === 'narrate') {
      text.textContent = presentation.text;
      return;
    }
    if (presentation.kind === 'say') {
      const character = characters[presentation.speaker];
      speaker.textContent = character?.name ?? presentation.speaker;
      speaker.hidden = false;
      text.textContent = presentation.text;
      return;
    }
    if (presentation.kind === 'choice') {
      advance.hidden = true;
      renderChoices(presentation.options);
      return;
    }
    if (presentation.kind === 'component') {
      text.textContent = `[${presentation.name}]`;
      return;
    }
    text.textContent = 'The End';
    ending.textContent = presentation.endingId;
    ending.hidden = false;
    advance.hidden = true;
    root.dataset.ending = presentation.endingId;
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
    choices.removeEventListener('click', choicesClick);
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
