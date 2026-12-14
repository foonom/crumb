// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMenu } from './menu';

afterEach(() => {
  document.body.replaceChildren();
});

describe('player menu', () => {
  it('opens as a dialog, focuses the first action, and restores focus on close', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Menu';
    document.body.append(trigger);
    trigger.focus();

    const menu = createMenu({
      label: 'Paused',
      actions: [
        { id: 'save', label: 'Save / Load', onSelect: vi.fn() },
        { id: 'backlog', label: 'Backlog', onSelect: vi.fn() },
      ],
    });
    document.body.append(menu.element);
    menu.openMenu();

    expect(menu.open).toBe(true);
    expect(menu.element.hidden).toBe(false);
    expect(document.activeElement?.textContent).toBe('Save / Load');
    expect(menu.element.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');

    menu.close();
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    menu.destroy();
  });

  it('keeps Tab and Shift+Tab inside the menu', () => {
    const menu = createMenu({
      label: 'Menu',
      actions: [
        { id: 'one', label: 'One', onSelect: vi.fn() },
        { id: 'two', label: 'Two', onSelect: vi.fn() },
      ],
    });
    document.body.append(menu.element);
    menu.openMenu();

    const close = menu.element.querySelector<HTMLButtonElement>('.crumb-menu-close');
    const first = menu.element.querySelector<HTMLButtonElement>('[data-crumb-menu-action="one"]');
    const last = menu.element.querySelector<HTMLButtonElement>('[data-crumb-menu-action="two"]');
    expect(first).not.toBeNull();
    expect(last).not.toBeNull();
    expect(close).not.toBeNull();

    last?.focus();
    last?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(close);

    close?.focus();
    close?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    );
    expect(document.activeElement).toBe(last);
  });

  it('closes on Escape and on a backdrop click', () => {
    const menu = createMenu({
      label: 'Menu',
      actions: [{ id: 'one', label: 'One', onSelect: vi.fn() }],
    });
    document.body.append(menu.element);
    menu.openMenu();
    menu.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.open).toBe(false);

    menu.openMenu();
    menu.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menu.open).toBe(false);
    menu.destroy();
  });

  it('runs an action once and closes unless keepOpen is set', () => {
    const onSelect = vi.fn();
    const onKeep = vi.fn();
    const menu = createMenu({
      label: 'Menu',
      actions: [
        { id: 'close', label: 'Close after', onSelect },
        { id: 'stay', label: 'Stay open', onSelect: onKeep, keepOpen: true },
      ],
    });
    document.body.append(menu.element);
    menu.openMenu();
    menu.element.querySelector<HTMLButtonElement>('[data-crumb-menu-action="stay"]')?.click();
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(menu.open).toBe(true);
    menu.element.querySelector<HTMLButtonElement>('[data-crumb-menu-action="close"]')?.click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(menu.open).toBe(false);
    menu.destroy();
  });

  it('replaces content and cleans up', () => {
    const menu = createMenu({
      label: 'Menu',
      actions: [],
      content: document.createElement('p'),
    });
    document.body.append(menu.element);
    const next = document.createElement('div');
    next.textContent = 'Settings';
    menu.setContent(next);
    expect(menu.element.textContent).toContain('Settings');
    menu.setContent(null);
    expect(menu.element.textContent).not.toContain('Settings');
    menu.destroy();
    expect(menu.element.isConnected).toBe(false);
  });

  it('hides disabled actions from initial focus', () => {
    const menu = createMenu({
      label: 'Menu',
      actions: [
        { id: 'disabled', label: 'Disabled', onSelect: vi.fn(), disabled: true },
        { id: 'enabled', label: 'Enabled', onSelect: vi.fn() },
      ],
    });
    document.body.append(menu.element);
    menu.openMenu();
    expect(document.activeElement?.textContent).toBe('Enabled');
    menu.destroy();
  });
});
