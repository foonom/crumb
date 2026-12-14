import {
  parseSave,
  type SaveData,
  type SaveSlotInfo,
  type SaveStore,
  validateSave,
} from '@crumb/core';

export const AUTOSAVE_SLOT_ID = 'autosave';
export const DEFAULT_SAVE_SLOTS = 12;

export function saveSlotId(index: number): string {
  return `slot-${index}`;
}

export interface SaveMenuOptions {
  store: SaveStore;
  /** Capture the current session state when saving. */
  serialize(): SaveData;
  /** Called after a slot has been read and validated by the core loader. */
  onLoad(data: SaveData): void | Promise<void>;
  onClose?(): void;
  slotCount?: number;
  autosaveId?: string;
}

export interface SaveMenu {
  readonly element: HTMLElement;
  refresh(): Promise<void>;
  save(slotId: string): Promise<void>;
  load(slotId: string): Promise<boolean>;
  remove(slotId: string): Promise<void>;
  exportSlot(slotId: string): Promise<string | null>;
  importSlot(slotId: string, raw: string): Promise<SaveData>;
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

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Save/load surface with twelve manual slots plus the autosave slot. Loading
 * delegates to the player, which replaces its session from the save data.
 */
export function createSaveMenu(options: SaveMenuOptions): SaveMenu {
  const slotCount = Math.max(1, options.slotCount ?? DEFAULT_SAVE_SLOTS);
  const autosaveId = options.autosaveId ?? AUTOSAVE_SLOT_ID;
  const menuId = nextMenuId;
  nextMenuId += 1;

  const section = element('section', 'crumb-save-menu');
  section.dataset.crumbSaveMenu = 'true';
  section.setAttribute('aria-label', 'Save and load');

  const header = element('div', 'crumb-save-menu-header');
  const title = element('h2', 'crumb-save-menu-title');
  title.textContent = 'Save / Load';
  header.append(title);
  if (options.onClose) {
    const close = element('button', 'crumb-button crumb-save-menu-close');
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => options.onClose?.());
    header.append(close);
  }

  const status = element('p', 'crumb-save-status');
  status.dataset.crumbSaveStatus = 'true';
  status.setAttribute('aria-live', 'polite');

  const list = element('ul', 'crumb-save-slots');
  list.dataset.crumbSaveSlots = 'true';

  const importPanel = element('div', 'crumb-save-import');
  const importTitle = element('h3', 'crumb-save-import-title');
  importTitle.textContent = 'Import JSON';
  const importSelect = element('select', 'crumb-save-import-slot');
  importSelect.dataset.crumbImportSlot = 'true';
  importSelect.setAttribute('aria-label', 'Import destination slot');
  const manualIds = Array.from({ length: slotCount }, (_, index) => saveSlotId(index + 1));
  for (const id of manualIds) {
    const option = element('option');
    option.value = id;
    option.textContent = `Slot ${id.replace('slot-', '')}`;
    importSelect.append(option);
  }
  const importText = element('textarea', 'crumb-save-import-text');
  importText.dataset.crumbImportText = 'true';
  importText.rows = 4;
  importText.placeholder = 'Paste exported save JSON';
  importText.id = `crumb-import-${menuId}`;
  const importLabel = element('label', 'crumb-save-import-label');
  importLabel.htmlFor = importText.id;
  importLabel.textContent = 'Save JSON';
  const importButton = element('button', 'crumb-button crumb-save-import-button');
  importButton.type = 'button';
  importButton.textContent = 'Import';
  importButton.dataset.crumbSaveAction = 'import';
  importPanel.append(importTitle, importSelect, importLabel, importText, importButton);

  section.append(header, status, list, importPanel);

  let destroyed = false;
  let slotInfos = new Map<string, SaveSlotInfo>();

  function setStatus(message: string): void {
    status.textContent = message;
  }

  function slotName(id: string): string {
    if (id === autosaveId) {
      return 'Autosave';
    }
    return `Slot ${id.replace('slot-', '')}`;
  }

  function actionButton(
    id: string,
    label: string,
    action: string,
    disabled: boolean,
  ): HTMLButtonElement {
    const button = element('button', 'crumb-button crumb-save-action');
    button.type = 'button';
    button.textContent = label;
    button.dataset.crumbSaveAction = action;
    button.setAttribute('aria-label', `${label} ${slotName(id)}`);
    button.disabled = disabled;
    return button;
  }

  function slotNode(id: string): HTMLLIElement {
    const info = slotInfos.get(id);
    const isAutosave = id === autosaveId;
    const item = element('li', 'crumb-save-slot');
    item.dataset.crumbSlotId = id;
    item.dataset.empty = info ? 'false' : 'true';

    const details = element('div', 'crumb-save-slot-details');
    const name = element('strong', 'crumb-save-slot-name');
    name.textContent = slotName(id);
    details.append(name);

    if (info) {
      const meta = element('span', 'crumb-save-slot-meta');
      meta.textContent = `${formatTime(info.savedAt)} · ${info.scene} · v${info.storyVersion}`;
      details.append(meta);
    } else {
      const empty = element('span', 'crumb-save-slot-meta');
      empty.textContent = 'Empty';
      details.append(empty);
    }

    const actions = element('div', 'crumb-save-slot-actions');
    if (!isAutosave) {
      actions.append(actionButton(id, 'Save', 'save', false));
    }
    actions.append(actionButton(id, 'Load', 'load', info === undefined));
    actions.append(actionButton(id, 'Export', 'export', info === undefined));
    if (!isAutosave) {
      actions.append(actionButton(id, 'Delete', 'delete', info === undefined));
    }

    item.append(details, actions);
    return item;
  }

  function renderList(): void {
    const ids = [autosaveId, ...manualIds];
    list.replaceChildren(...ids.map(slotNode));
  }

  async function refresh(): Promise<void> {
    if (destroyed) {
      return;
    }
    try {
      const infos = await options.store.list();
      slotInfos = new Map(infos.map((info) => [info.id, info]));
      renderList();
    } catch (error) {
      setStatus(`Could not read save slots: ${describeError(error)}`);
    }
  }

  async function save(id: string): Promise<void> {
    await options.store.write(id, options.serialize());
    await refresh();
    setStatus(`Saved ${slotName(id)}.`);
  }

  async function load(id: string): Promise<boolean> {
    const data = await options.store.read(id);
    if (!data) {
      setStatus(`${slotName(id)} is empty.`);
      return false;
    }
    await options.onLoad(data);
    setStatus(`Loaded ${slotName(id)}.`);
    return true;
  }

  async function remove(id: string): Promise<void> {
    await options.store.delete(id);
    await refresh();
    setStatus(`Deleted ${slotName(id)}.`);
  }

  async function exportSlot(id: string): Promise<string | null> {
    const data = await options.store.read(id);
    if (!data) {
      setStatus(`${slotName(id)} is empty.`);
      return null;
    }
    const raw = JSON.stringify(data, null, 2);
    importText.value = raw;
    setStatus(`Exported ${slotName(id)} into the JSON box.`);
    return raw;
  }

  async function importSlot(id: string, raw: string): Promise<SaveData> {
    const data = parseSave(raw);
    const errors = validateSave(data).filter((diagnostic) => diagnostic.severity === 'error');
    const first = errors[0];
    if (first) {
      throw new Error(`Cannot import save: ${first.message}`);
    }
    const valid = data as SaveData;
    await options.store.write(id, valid);
    await refresh();
    setStatus(`Imported ${slotName(id)}.`);
    return valid;
  }

  async function runAction(action: string, id: string): Promise<void> {
    try {
      if (action === 'save') {
        await save(id);
        return;
      }
      if (action === 'load') {
        await load(id);
        return;
      }
      if (action === 'delete') {
        await remove(id);
        return;
      }
      if (action === 'export') {
        await exportSlot(id);
      }
    } catch (error) {
      setStatus(describeError(error));
    }
  }

  function handleClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-crumb-save-action]');
    if (!button || button.disabled) {
      return;
    }
    const action = button.dataset.crumbSaveAction;
    if (!action) {
      return;
    }
    if (action === 'import') {
      const raw = importText.value;
      void importSlot(importSelect.value, raw).catch((error: unknown) => {
        setStatus(describeError(error));
      });
      return;
    }
    const slot = button.closest<HTMLElement>('[data-crumb-slot-id]');
    const id = slot?.dataset.crumbSlotId;
    if (id) {
      void runAction(action, id);
    }
  }

  section.addEventListener('click', handleClick);

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    section.removeEventListener('click', handleClick);
    section.remove();
  }

  void refresh();

  return {
    element: section,
    refresh,
    save,
    load,
    remove,
    exportSlot,
    importSlot,
    destroy,
  };
}
