import type {
  JsonObject,
  JsonValue,
  SaveData,
  Session,
  StoryDefinition,
  StoryState,
  TimelineEntry,
} from '@crumb/core';

import type { Player } from '../player';
import { type DevApi, installDevApi } from './dev-api';
import {
  renderAssetsPanel,
  renderBacklogPanel,
  renderConsolePanel,
  renderScenesPanel,
  renderStatePanel,
  renderTimelinePanel,
} from './panels';

export interface InspectorOptions {
  story: StoryDefinition;
  /** Read the live session; the player replaces it after load and jump. */
  getSession(): Session;
  jump(scene: string): void;
  choose?(index: number): void;
  rewindTo?(timelineId: number): void;
  serialize?(): SaveData;
  /** Ask the host to re-render after a state edit. */
  refresh?(): void;
  /** Observe host snapshots, including after the session is replaced. */
  subscribe?(onChange: () => void): () => void;
  rewindEnabled?: boolean;
  mount?: HTMLElement;
  /** Install `window.__CRUMB__`. */
  devApi?: boolean;
  hotkey?: boolean;
  initiallyOpen?: boolean;
}

export interface Inspector extends DevApi {
  readonly element: HTMLElement;
  readonly open: boolean;
  readonly errors: readonly string[];
  toggle(): void;
  openInspector(): void;
  close(): void;
  refresh(): void;
  reportError(error: unknown): void;
  destroy(): void;
}

const TABS = [
  { id: 'state', label: 'State' },
  { id: 'scenes', label: 'Scenes' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'assets', label: 'Assets' },
  { id: 'backlog', label: 'Backlog' },
  { id: 'console', label: 'Console' },
] as const;

type TabId = (typeof TABS)[number]['id'];

let nextInspectorId = 1;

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

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Dev-only overlay over a live session. It observes the runtime instead of
 * owning a parallel state, so state edits, jumps, and rewinds are the same
 * operations the story sees.
 */
export function createInspector(options: InspectorOptions): Inspector {
  const inspectorId = nextInspectorId;
  nextInspectorId += 1;
  const panelId = `crumb-inspector-${inspectorId}`;

  const root = element('div', 'crumb-inspector');
  root.dataset.crumbInspector = 'true';

  const toggleButton = element('button', 'crumb-button crumb-inspector-toggle');
  toggleButton.type = 'button';
  toggleButton.dataset.crumbInspectorToggle = 'true';
  toggleButton.textContent = 'Inspect';
  toggleButton.setAttribute('aria-controls', panelId);
  toggleButton.setAttribute('aria-expanded', 'false');

  const shell = element('aside', 'crumb-inspector-shell');
  shell.id = panelId;
  shell.dataset.crumbInspectorShell = 'true';
  shell.hidden = true;
  shell.setAttribute('aria-label', 'Crumb inspector');

  const header = element('div', 'crumb-inspector-header');
  const title = element('h2', 'crumb-inspector-title');
  title.textContent = 'Crumb Inspector';
  const closeButton = element('button', 'crumb-button crumb-inspector-close');
  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  header.append(title, closeButton);

  const tabList = element('div', 'crumb-inspector-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Inspector panels');
  const tabButtons = new Map<TabId, HTMLButtonElement>();
  for (const tab of TABS) {
    const button = element('button', 'crumb-inspector-tab');
    button.type = 'button';
    button.id = `${panelId}-tab-${tab.id}`;
    button.dataset.crumbInspectorTab = tab.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', `${panelId}-${tab.id}`);
    button.textContent = tab.label;
    button.addEventListener('click', () => {
      activeTab = tab.id;
      render();
    });
    tabButtons.set(tab.id, button);
    tabList.append(button);
  }

  const body = element('div', 'crumb-inspector-body');
  body.dataset.crumbInspectorBody = 'true';
  shell.append(header, tabList, body);
  root.append(toggleButton, shell);

  const mount = options.mount ?? document.body;
  mount.append(root);

  const errors: string[] = [];
  let activeTab: TabId = 'state';
  let destroyed = false;

  function session(): Session {
    return options.getSession();
  }

  function sync(): void {
    options.refresh?.();
    render();
  }

  function replaceVars(vars: JsonObject): void {
    const target = session().state.vars;
    for (const key of Object.keys(target)) {
      delete target[key];
    }
    Object.assign(target, vars);
    sync();
  }

  function render(): void {
    if (destroyed) {
      return;
    }
    const current = session();
    const panels = [
      renderStatePanel(current, options.story, {
        onSetVar(name: string, value: JsonValue) {
          current.state.vars[name] = value;
          sync();
        },
        onResetState() {
          replaceVars(structuredClone(options.story.vars));
        },
        onImportState(vars: JsonObject) {
          replaceVars(structuredClone(vars));
        },
      }),
      renderScenesPanel(options.story, current, { onJump: jump }),
      renderTimelinePanel(
        current.timeline,
        { onRewind: rewindTo },
        options.rewindEnabled ?? options.story.player.rewind !== 'off',
      ),
      renderAssetsPanel(options.story),
      renderBacklogPanel(current.backlog),
      renderConsolePanel(errors, () => {
        errors.length = 0;
        render();
      }),
    ];

    for (const node of panels) {
      const id = node.dataset.crumbInspectorPanel as TabId;
      node.id = `${panelId}-${id}`;
      node.setAttribute('role', 'tabpanel');
      node.setAttribute('aria-labelledby', `${panelId}-tab-${id}`);
      node.hidden = id !== activeTab;
    }
    for (const [id, button] of tabButtons) {
      button.setAttribute('aria-selected', String(id === activeTab));
      button.tabIndex = id === activeTab ? 0 : -1;
    }
    body.replaceChildren(...panels);
  }

  function reportError(error: unknown): void {
    errors.push(describeError(error));
    if (errors.length > 50) {
      errors.shift();
    }
    if (!shell.hidden) {
      render();
    }
  }

  function openInspector(): void {
    if (destroyed || !shell.hidden) {
      return;
    }
    shell.hidden = false;
    toggleButton.setAttribute('aria-expanded', 'true');
    render();
    closeButton.focus();
  }

  function close(): void {
    if (destroyed || shell.hidden) {
      return;
    }
    shell.hidden = true;
    toggleButton.setAttribute('aria-expanded', 'false');
    toggleButton.focus();
  }

  function toggle(): void {
    if (shell.hidden) {
      openInspector();
    } else {
      close();
    }
  }

  function getState(): StoryState {
    return structuredClone(session().state);
  }

  function getTimeline(): TimelineEntry[] {
    return structuredClone([...session().timeline]);
  }

  function choose(index: number): void {
    try {
      if (options.choose) {
        options.choose(index);
      } else {
        session().choose(index);
      }
      render();
    } catch (error) {
      reportError(error);
    }
  }

  function rewindTo(timelineId: number): void {
    try {
      if (options.rewindTo) {
        options.rewindTo(timelineId);
      } else {
        session().rewindTo(timelineId);
      }
      render();
    } catch (error) {
      reportError(error);
    }
  }

  function jump(scene: string): void {
    try {
      if (!(scene in options.story.scenes)) {
        throw new Error(`Unknown scene "${scene}".`);
      }
      options.jump(scene);
      render();
    } catch (error) {
      reportError(error);
    }
  }

  function exportSave(): SaveData {
    if (!options.serialize) {
      throw new Error('This inspector has no save serializer.');
    }
    return options.serialize();
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    document.removeEventListener('keydown', hotkey);
    unsubscribe();
    uninstallApi();
    root.remove();
  }

  function hotkey(event: KeyboardEvent): void {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }
    if (
      event.key !== 'F2' &&
      !(event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'i')
    ) {
      return;
    }
    event.preventDefault();
    toggle();
  }

  toggleButton.addEventListener('click', toggle);
  closeButton.addEventListener('click', close);
  if (options.hotkey ?? true) {
    document.addEventListener('keydown', hotkey);
  }

  let unsubscribe: () => void = () => {};
  let uninstallApi: () => void = () => {};

  const inspector: Inspector = {
    element: root,
    get open() {
      return !shell.hidden;
    },
    get errors() {
      return errors;
    },
    toggle,
    openInspector,
    close,
    refresh: render,
    reportError,
    getState,
    getTimeline,
    choose,
    rewindTo,
    jump,
    exportSave,
    destroy,
  };

  if (options.devApi) {
    uninstallApi = installDevApi(inspector);
  }
  unsubscribe = options.subscribe?.(() => render()) ?? (() => {});
  render();
  if (options.initiallyOpen) {
    openInspector();
  }

  return inspector;
}

export type PlayerInspectorOptions = Partial<
  Pick<InspectorOptions, 'mount' | 'devApi' | 'hotkey' | 'initiallyOpen' | 'rewindEnabled'>
>;

/** Wire an inspector to a live player, including dev API and snapshot refresh. */
export function createPlayerInspector(
  player: Player,
  options: PlayerInspectorOptions = {},
): Inspector {
  const inspectorOptions: InspectorOptions = {
    story: player.story,
    getSession: () => player.session,
    choose: (index: number) => player.session.choose(index),
    rewindTo: (timelineId: number) => player.rewindTo(timelineId),
    jump(scene: string) {
      if (!(scene in player.story.scenes)) {
        throw new Error(`Unknown scene "${scene}".`);
      }
      const save = player.serialize();
      save.state.scene = scene;
      save.state.pc = 0;
      player.load(save);
    },
    serialize: () => player.serialize(),
    refresh: () => player.refresh(),
    subscribe: (onChange) => player.subscribe(onChange),
    rewindEnabled: options.rewindEnabled ?? player.config.rewind !== 'off',
    devApi: options.devApi ?? true,
  };
  if (options.mount) {
    inspectorOptions.mount = options.mount;
  }
  if (options.hotkey !== undefined) {
    inspectorOptions.hotkey = options.hotkey;
  }
  if (options.initiallyOpen !== undefined) {
    inspectorOptions.initiallyOpen = options.initiallyOpen;
  }
  return createInspector(inspectorOptions);
}
