// @vitest-environment happy-dom

import {
  type BacklogEntry,
  choose,
  createMemorySaveStore,
  createSession,
  defineStory,
  end,
  narrate,
  type SaveData,
} from '@crumb/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBacklog } from './backlog';
import { createRewindDialog } from './rewind-dialog';
import { AUTOSAVE_SLOT_ID, createSaveMenu, saveSlotId } from './save-menu';

function makeStory() {
  return defineStory({
    id: 'save-menu-story',
    title: 'Save Menu Story',
    start: 'start',
    scenes: {
      start: [narrate('Before.'), choose([{ text: 'Go', to: 'ending' }])],
      ending: [end('done')],
    },
  });
}

function makeSave(): SaveData {
  const session = createSession(makeStory(), { seed: 7 });
  session.start();
  session.advance();
  return session.serialize();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('save menu', () => {
  it('saves, loads, exports, imports, and deletes slots through the store', async () => {
    const save = makeSave();
    const store = createMemorySaveStore({ [saveSlotId(1)]: save });
    const onLoad = vi.fn();
    const menu = createSaveMenu({
      store,
      serialize: () => makeSave(),
      onLoad,
    });
    document.body.append(menu.element);
    await menu.refresh();

    expect(store.snapshot()[saveSlotId(1)]).toBeDefined();
    const slotOne = menu.element.querySelector(`[data-crumb-slot-id="${saveSlotId(1)}"]`);
    expect(slotOne?.getAttribute('data-empty')).toBe('false');
    expect(
      slotOne?.querySelector('[data-crumb-save-action="load"]')?.getAttribute('aria-label'),
    ).toBe('Load Slot 1');

    expect(await menu.load(saveSlotId(1))).toBe(true);
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ formatVersion: 1 }));

    const exported = await menu.exportSlot(saveSlotId(1));
    expect(exported).toContain('"formatVersion": 1');
    const imported = await menu.importSlot(saveSlotId(2), exported as string);
    expect(imported.state.scene).toBe('start');
    expect(store.snapshot()[saveSlotId(2)]).toBeDefined();

    await menu.save(saveSlotId(3));
    expect(store.snapshot()[saveSlotId(3)]).toBeDefined();

    await menu.remove(saveSlotId(3));
    expect(store.snapshot()[saveSlotId(3)]).toBeUndefined();
    menu.destroy();
  });

  it('shows the autosave slot without manual save or delete actions', async () => {
    const save = makeSave();
    const store = createMemorySaveStore({ [AUTOSAVE_SLOT_ID]: save });
    const menu = createSaveMenu({ store, serialize: () => save, onLoad: vi.fn() });
    document.body.append(menu.element);
    await menu.refresh();

    const autosave = menu.element.querySelector(`[data-crumb-slot-id="${AUTOSAVE_SLOT_ID}"]`);
    expect(autosave?.textContent).toContain('Autosave');
    expect(autosave?.querySelector('[data-crumb-save-action="save"]')).toBeNull();
    expect(autosave?.querySelector('[data-crumb-save-action="delete"]')).toBeNull();
    expect(
      autosave?.querySelector<HTMLButtonElement>('[data-crumb-save-action="load"]')?.disabled,
    ).toBe(false);
  });

  it('renders twelve manual slots plus autosave', async () => {
    const store = createMemorySaveStore();
    const menu = createSaveMenu({ store, serialize: () => makeSave(), onLoad: vi.fn() });
    document.body.append(menu.element);
    await menu.refresh();

    expect(menu.element.querySelectorAll('[data-crumb-slot-id]')).toHaveLength(13);
    expect(menu.element.querySelectorAll('[data-crumb-slot-id^="slot-"]')).toHaveLength(12);
  });

  it('rejects malformed imported JSON without writing a slot', async () => {
    const store = createMemorySaveStore();
    const menu = createSaveMenu({
      store,
      serialize: () => makeSave(),
      onLoad: vi.fn(),
    });

    await expect(menu.importSlot(saveSlotId(1), '{nope')).rejects.toThrow('not valid JSON');
    await expect(
      menu.importSlot(saveSlotId(1), JSON.stringify({ formatVersion: 2 })),
    ).rejects.toThrow('Unsupported save format version');
    expect(store.snapshot()[saveSlotId(1)]).toBeUndefined();
  });

  it('invokes close from the header button', () => {
    const store = createMemorySaveStore();
    const onClose = vi.fn();
    const menu = createSaveMenu({
      store,
      serialize: () => makeSave(),
      onLoad: vi.fn(),
      onClose,
    });
    document.body.append(menu.element);
    menu.element.querySelector<HTMLButtonElement>('.crumb-save-menu-close')?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('backlog view', () => {
  const entries: BacklogEntry[] = [
    { id: 1, kind: 'narrate', scene: 'start', text: 'Before.' },
    { id: 2, kind: 'choice', scene: 'start', text: 'Go', timelineId: 4 },
    { id: 3, kind: 'end', scene: 'ending', text: 'done' },
  ];

  it('renders entries and calls back when a rewind button is used', () => {
    const onRewind = vi.fn();
    const backlog = createBacklog({ rewindEnabled: true, onRewind });
    document.body.append(backlog.element);
    backlog.render(entries);

    expect(backlog.element.querySelectorAll('.crumb-backlog-entry')).toHaveLength(3);
    expect(
      backlog.element.querySelector('.crumb-backlog-entry[data-kind="choice"]')?.textContent,
    ).toContain('Go');
    backlog.element.querySelector<HTMLButtonElement>('[data-rewind-id="4"]')?.click();
    expect(onRewind).toHaveBeenCalledWith(4);
    backlog.destroy();
  });

  it('hides rewind buttons when rewind is disabled', () => {
    const backlog = createBacklog({ rewindEnabled: false });
    backlog.render(entries);
    expect(backlog.element.querySelector('[data-rewind-id]')).toBeNull();
    backlog.destroy();
  });
});

describe('rewind dialog', () => {
  const entry: BacklogEntry = {
    id: 2,
    kind: 'choice',
    scene: 'start',
    text: 'Go',
    timelineId: 4,
  };

  it('confirms and cancels', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const dialog = createRewindDialog({ entry, onConfirm, onCancel });
    document.body.append(dialog.element);
    dialog.focus();
    expect(document.activeElement).toBe(dialog.element.querySelector('.crumb-rewind-cancel'));
    dialog.element.querySelector<HTMLButtonElement>('.crumb-rewind-confirm')?.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(dialog.element.isConnected).toBe(false);
    dialog.destroy();

    const cancelled = createRewindDialog({ entry, onConfirm, onCancel });
    document.body.append(cancelled.element);
    cancelled.element.querySelector<HTMLButtonElement>('.crumb-rewind-cancel')?.click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    cancelled.destroy();
  });

  it('closes on Escape', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const dialog = createRewindDialog({ entry, onConfirm, onCancel });
    document.body.append(dialog.element);
    dialog.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    dialog.destroy();
  });
});
