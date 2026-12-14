import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const LIGHTHOUSE_URL = 'http://127.0.0.1:4322/';

type CrumbWindow = Window & {
  crumbPlayer?: {
    audio: { readonly unlocked: boolean; readonly musicAsset: string | null };
    settings: { update(patch: { textSpeed?: 'slow' | 'normal' | 'instant' }): unknown };
    session: { state: { vars: Record<string, unknown> } };
  };
};

async function setInstantText(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as CrumbWindow).crumbPlayer?.settings.update({ textSpeed: 'instant' });
  });
}

async function openMenu(page: Page): Promise<void> {
  await page.locator('[data-crumb-menu-button]').click();
  await expect(page.locator('[data-crumb-menu]')).toBeVisible();
}

async function openBacklog(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('[data-crumb-menu-action="backlog"]').click();
  await expect(page.locator('[data-crumb-backlog]')).toBeVisible();
}

/** Click through narration until the next choice is on screen. */
async function advanceToChoice(page: Page): Promise<void> {
  const advance = page.locator('[data-crumb-advance]');
  const choice = page.locator('[data-choice-index]').first();
  for (let step = 0; step < 80; step += 1) {
    if (await choice.isVisible()) {
      return;
    }
    if (await page.locator('[data-crumb-component]').isVisible()) {
      throw new Error('Reached a custom component before the expected choice.');
    }
    if (!(await advance.isVisible())) {
      throw new Error(`No advance control while looking for a choice at step ${step}.`);
    }
    await advance.click();
  }
  throw new Error('Story did not reach a choice within 80 advances.');
}

/** Click through narration until the custom component mounts. */
async function advanceToComponent(page: Page): Promise<void> {
  const advance = page.locator('[data-crumb-advance]');
  const component = page.locator('[data-crumb-component]');
  for (let step = 0; step < 60; step += 1) {
    if (await component.isVisible()) {
      return;
    }
    if (!(await advance.isVisible())) {
      throw new Error(`No advance control while looking for the component at step ${step}.`);
    }
    await advance.click();
  }
  throw new Error('Story did not reach the lantern component within 60 advances.');
}

async function choose(page: Page, text: string): Promise<void> {
  const option = page.locator('[data-choice-index]').filter({ hasText: text });
  await expect(option).toHaveCount(1);
  await option.click();
}

async function expectText(page: Page, text: string): Promise<void> {
  await expect(page.locator('.crumb-text')).toContainText(text);
}

async function seriousViolations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.description}`);
}

test.beforeEach(async ({ page }) => {
  await page.goto(LIGHTHOUSE_URL);
  await expect(page.locator('[data-crumb-root]')).toBeVisible();
  await setInstantText(page);
});

test('plays the example with audio, a conditional choice, and the lantern component', async ({
  page,
}) => {
  const background = page.locator('[data-crumb-stage-background]');
  await expect(background).toHaveAttribute('data-asset', 'shore-night');
  expect(await background.getAttribute('style')).toContain('background-image: url(');

  await page.locator('[data-crumb-advance]').click();
  const audio = await page.evaluate(() => {
    const player = (window as CrumbWindow).crumbPlayer;
    return { unlocked: player?.audio.unlocked, music: player?.audio.musicAsset };
  });
  expect(audio.unlocked).toBe(true);
  expect(audio.music).toBe('storm');

  await advanceToChoice(page);
  await choose(page, 'Follow Mara up the stairs');
  await advanceToChoice(page);
  await choose(page, 'Tell her why you came');
  await advanceToChoice(page);

  // Trust is high enough for the conditional option.
  await expect(
    page.locator('[data-choice-index]').filter({ hasText: 'Take her hand' }),
  ).toHaveCount(1);
  await choose(page, 'Take her hand');
  await advanceToChoice(page);
  await expect(
    page.locator('[data-choice-index]').filter({ hasText: 'Use the brass key' }),
  ).toHaveCount(0);
  await choose(page, 'Put your shoulder to the door');

  await advanceToComponent(page);
  const component = page.locator('[data-crumb-component]');
  await expect(component).toContainText('The lamp at Crumb Point');
  await expect(page.locator('[data-crumb-advance]')).toBeHidden();
  expect(await seriousViolations(page)).toEqual([]);

  await page.locator('[data-lantern-step="0"]').click();
  await page.locator('[data-lantern-step="1"]').click();
  await page.locator('[data-lantern-step="2"]').click();

  const lit = await page.evaluate(
    () => (window as CrumbWindow).crumbPlayer?.session.state.vars.lanternLit,
  );
  expect(lit).toBe(true);
  await expect(component).toContainText('The wick catches.');
  await page.locator('[data-lantern-done]').click();
  await expect(component).toBeHidden();
  await expectText(page, 'The lamp catches. Light pours through the lens');
});

test('rewinds from the backlog and takes the other branch', async ({ page }) => {
  await advanceToChoice(page);
  await choose(page, 'Search the boathouse first');
  await expectText(page, 'The boathouse smells of tar, rope, and old rain.');

  await openBacklog(page);
  const rewind = page
    .locator('[data-crumb-backlog] [data-rewind-id]')
    .filter({ hasText: 'Rewind' })
    .first();
  await expect(rewind).toBeVisible();
  await rewind.click();

  const dialog = page.locator('[data-crumb-rewind-dialog]');
  await expect(dialog).toBeVisible();
  await dialog.locator('.crumb-rewind-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-choice-index]')).toHaveCount(2);

  await choose(page, 'Follow Mara up the stairs');
  await expectText(page, 'The tower stairs spiral up through cold stone.');
});

test('saves, reloads the page, loads the slot, and continues', async ({ page }) => {
  await advanceToChoice(page);
  await openMenu(page);
  await page.locator('[data-crumb-menu-action="save"]').click();
  await page.locator('[data-crumb-slot-id="slot-1"] [data-crumb-save-action="save"]').click();
  await expect(page.locator('[data-crumb-save-status]')).toHaveText('Saved Slot 1.');
  await page.locator('.crumb-save-menu-close').click();
  await expect(page.locator('[data-crumb-modal]')).toBeHidden();

  await page.reload();
  await expect(page.locator('[data-crumb-root]')).toBeVisible();
  await setInstantText(page);

  await openMenu(page);
  await page.locator('[data-crumb-menu-action="save"]').click();
  const load = page.locator('[data-crumb-slot-id="slot-1"] [data-crumb-save-action="load"]');
  await expect(load).toBeEnabled();
  await load.click();
  await expect(page.locator('[data-crumb-modal]')).toBeHidden();
  await expect(page.locator('[data-choice-index]')).toHaveCount(2);

  await choose(page, 'Follow Mara up the stairs');
  await expectText(page, 'The tower stairs spiral up through cold stone.');
  await advanceToChoice(page);
  await expect(page.locator('[data-choice-index]')).toHaveCount(2);
});
