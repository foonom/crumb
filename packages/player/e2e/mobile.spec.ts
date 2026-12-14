import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

async function advanceToChoice(page: Page): Promise<void> {
  const advance = page.locator('[data-crumb-advance]');
  await expect(advance).toBeVisible();
  await advance.click();
  await expect(page.locator('.crumb-speaker')).toHaveText('Ada');
  await advance.click();
  await expect(page.locator('[data-choice-index]')).toHaveCount(2);
}

async function openMenu(page: Page): Promise<void> {
  await page.locator('[data-crumb-menu-button]').click();
  await expect(page.locator('[data-crumb-menu]')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-crumb-root]')).toBeVisible();
});

test('fits the viewport with 44px touch targets', async ({ page }) => {
  await advanceToChoice(page);

  const layout = await page.evaluate(() => {
    const root = document.documentElement;
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .filter((button) => {
        const style = getComputedStyle(button);
        return (
          style.display !== 'none' && style.visibility !== 'hidden' && button.offsetParent !== null
        );
      })
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          label: button.getAttribute('aria-label') ?? button.textContent ?? '',
          width: rect.width,
          height: rect.height,
        };
      });
    return {
      viewport: window.innerWidth,
      scrollWidth: root.scrollWidth,
      buttons,
    };
  });

  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewport);
  for (const button of layout.buttons) {
    expect(button.width, `${button.label} width`).toBeGreaterThanOrEqual(44);
    expect(button.height, `${button.label} height`).toBeGreaterThanOrEqual(44);
  }

  const isMobile = test.info().project.name === 'mobile';
  const first = page.locator('[data-choice-index="0"]');
  if (isMobile) {
    await first.tap();
  } else {
    await first.click();
  }
  await expect(page.locator('.crumb-text')).toContainText('You climb the stairs.');
  await page.locator('[data-crumb-advance]').click();
  await expect(page.locator('[data-crumb-root]')).toHaveAttribute('data-ending', 'stairs-end');
});

test('supports keyboard choices, menu focus trapping, and Escape', async ({ page }) => {
  await advanceToChoice(page);

  const first = page.locator('[data-choice-index="0"]');
  const second = page.locator('[data-choice-index="1"]');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(second).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.crumb-text')).toContainText('You climb the stairs.');

  await page.reload();
  const menuButton = page.locator('[data-crumb-menu-button]');
  await menuButton.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('[data-crumb-menu]');
  await expect(menu).toBeVisible();
  const save = page.locator('[data-crumb-menu-action="save"]');
  await expect(save).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.locator('[data-crumb-menu-action="backlog"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.crumb-menu-close')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test('opens the save menu as a modal with trapped focus', async ({ page }) => {
  await advanceToChoice(page);
  await openMenu(page);
  await page.locator('[data-crumb-menu-action="save"]').click();

  const modal = page.locator('[data-crumb-modal]');
  await expect(modal).toBeVisible();
  await expect(page.locator('[data-crumb-save-menu]')).toBeVisible();
  await expect(page.locator('.crumb-save-menu-close')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
});

test('carries no serious or critical axe violations', async ({ page }) => {
  const base = await new AxeBuilder({ page }).analyze();
  const baseBad = base.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(baseBad).toEqual([]);

  await advanceToChoice(page);
  const choice = await new AxeBuilder({ page }).analyze();
  const choiceBad = choice.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(choiceBad).toEqual([]);

  await openMenu(page);
  const menu = await new AxeBuilder({ page }).analyze();
  const menuBad = menu.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(menuBad).toEqual([]);
});

test('saves and loads a slot without reloading the page', async ({ page }) => {
  await advanceToChoice(page);
  await openMenu(page);
  await page.locator('[data-crumb-menu-action="save"]').click();

  const slot = page.locator('[data-crumb-slot-id="slot-1"]');
  await slot.locator('[data-crumb-save-action="save"]').click();
  await expect(page.locator('[data-crumb-save-status]')).toHaveText('Saved Slot 1.');
  await page.locator('.crumb-save-menu-close').click();
  await expect(page.locator('[data-crumb-modal]')).toBeHidden();

  await page.locator('[data-choice-index="0"]').click();
  await expect(page.locator('.crumb-text')).toContainText('You climb the stairs.');
  await page.locator('[data-crumb-advance]').click();
  await expect(page.locator('[data-crumb-root]')).toHaveAttribute('data-ending', 'stairs-end');

  await openMenu(page);
  await page.locator('[data-crumb-menu-action="save"]').click();
  await page.locator('[data-crumb-slot-id="slot-1"] [data-crumb-save-action="load"]').click();
  await expect(page.locator('[data-crumb-modal]')).toBeHidden();
  await expect(page.locator('[data-choice-index]')).toHaveCount(2);
});

test('keeps large text inside the viewport', async ({ page }) => {
  await page.evaluate(() => {
    window.crumbPlayer?.settings.update({ textScale: 1.5 });
  });
  await advanceToChoice(page);

  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  const style = await page
    .locator('[data-crumb-root]')
    .evaluate((node) => getComputedStyle(node).fontSize);
  expect(style).toBe('24px');
});
