import type {
  BacklogEntry,
  CharacterDef,
  ComponentDef,
  ComponentInstance,
  ComponentPresentation,
  Presentation,
  PresentedChoiceOption,
  SessionSnapshot,
  StageState,
  StoryContext,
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
  /** Custom component registry keyed by command name. */
  components?: Record<string, ComponentDef>;
  /** Session-backed context handed to custom components. */
  getComponentContext?: () => StoryContext;
  /** Called when a custom component completes; defaults to advancing. */
  onComponentDone?: () => void;
  /** Map a background asset id to a URL. */
  resolveBackground?: (asset: string) => string;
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

  const stageView = createStage({
    theme,
    ...(options.resolveBackground === undefined
      ? {}
      : { resolveBackground: options.resolveBackground }),
  });
  const stage = stageView.element;

  const content = element('div', 'crumb-content');

  const componentHost = element('section', 'crumb-component');
  componentHost.dataset.crumbComponent = 'true';
  componentHost.hidden = true;
  let componentInstance: ComponentInstance | null = null;
  let componentGeneration = 0;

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

  content.append(backlog, componentHost, dialogue, choices, advance);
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

  function destroyComponent(): void {
    componentGeneration += 1;
    const instance = componentInstance;
    componentInstance = null;
    if (instance) {
      try {
        instance.destroy();
      } catch (error) {
        console.error('[crumb] component destroy failed', error);
      }
    }
    componentHost.replaceChildren();
    componentHost.hidden = true;
    delete componentHost.dataset.missing;
  }

  function showComponentError(name: string, message: string): void {
    const title = element('p', 'crumb-component-title');
    title.textContent = 'Custom component unavailable';
    const detail = element('p', 'crumb-component-error');
    detail.textContent = message;
    const label = element('code', 'crumb-component-name');
    label.textContent = name;
    componentHost.replaceChildren(title, detail, label);
    componentHost.hidden = false;
    componentHost.dataset.missing = name;
  }

  /** Returns true when the component mounted and owns the advance action. */
  function renderComponent(presentation: ComponentPresentation): boolean {
    const definition = options.components?.[presentation.name];
    if (!definition) {
      showComponentError(
        presentation.name,
        'The story has no component registered under this name.',
      );
      return false;
    }
    const context = options.getComponentContext?.();
    if (!context) {
      showComponentError(presentation.name, 'This renderer has no session context for components.');
      return false;
    }

    const generation = componentGeneration;
    let settled = false;
    const done = (): void => {
      if (destroyed || settled || generation !== componentGeneration) {
        return;
      }
      settled = true;
      if (options.onComponentDone) {
        options.onComponentDone();
      } else {
        options.onAdvance();
      }
    };

    try {
      const instance = definition.render(presentation.props, {
        get vars() {
          return context.vars;
        },
        get visited() {
          return context.visited;
        },
        random: () => context.random(),
        chance: (probability: number) => context.chance(probability),
        seen: (scene: string) => context.seen(scene),
        done,
      });
      if (destroyed || generation !== componentGeneration || settled) {
        instance.destroy();
        return false;
      }
      componentInstance = instance;
      componentHost.append(instance.element);
      componentHost.hidden = false;
      return true;
    } catch (error) {
      showComponentError(presentation.name, error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  let renderGeneration = 0;

  function renderPresentation(presentation: Presentation | null): void {
    renderGeneration += 1;
    const renderToken = renderGeneration;
    destroyComponent();
    clearChoices();
    advance.hidden = false;
    delete root.dataset.ending;
    delete root.dataset.component;
    dialogue.hidden = false;
    dialogueView.render(presentation);

    if (presentation === null) {
      root.dataset.kind = 'idle';
      return;
    }

    root.dataset.kind = presentation.kind;
    if (presentation.kind === 'component') {
      root.dataset.component = presentation.name;
      const mounted = renderComponent(presentation);
      if (renderToken !== renderGeneration) {
        return;
      }
      dialogue.hidden = true;
      advance.hidden = mounted;
      return;
    }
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
    destroyComponent();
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
