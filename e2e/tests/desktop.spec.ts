import { expect, test } from '@playwright/test';

test.describe('phone controls with a mouse and a keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/kit');
    await expect(page.getByRole('heading', { name: 'UI kit' })).toBeVisible();
  });

  test('the slider follows the mouse and the arrow keys', async ({ page }) => {
    const knob = page.getByRole('slider').first();
    const track = (await page.locator('app-slide-to-confirm').first().boundingBox())!;
    const start = (await knob.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + track.width / 2, start.y + start.height / 2, { steps: 5 });
    await expect(knob).not.toHaveAttribute('aria-valuenow', '0');
    await page.mouse.up();
    await expect(knob).toHaveAttribute('aria-valuenow', '0');
    // The knob slides back with a transition: grab it once it is back
    await page.waitForTimeout(400);

    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + track.width, start.y + start.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(knob).toHaveAttribute('aria-valuenow', '100');

    const reject = page.getByRole('slider').nth(1);
    await reject.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(reject).toHaveAttribute('aria-valuenow', '25');
    await page.keyboard.press('End');
    await expect(reject).toHaveAttribute('aria-valuenow', '100');
  });

  test('the PIN can be typed, and Enter submits it', async ({ page }) => {
    await page.keyboard.type('1234');
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('status', { name: '3 digits entered' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Entered')).toHaveCount(0);
    await page.keyboard.type('456');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Entered 6 digits')).toBeVisible();
  });

  test('Escape closes the confirmation sheet', async ({ page }) => {
    await page.getByRole('button', { name: 'Open a confirmation sheet' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Last result: cancelled')).toBeVisible();
  });

  test('the open sheet takes the focus and the keys, and gives the focus back', async ({
    page,
  }) => {
    await page.keyboard.type('12');
    const opener = page.getByRole('button', { name: 'Open a confirmation sheet' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(sheet.getByRole('slider')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(sheet.getByRole('slider')).toBeFocused();

    // The keypad behind the sheet takes no digits, and Enter does not submit it
    await page.keyboard.type('5555');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status', { name: '2 digits entered' })).toBeVisible();
    await expect(page.getByText('Entered')).toHaveCount(0);
    await expect(sheet).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
  });
});

test('a language picked in one tab is followed by the other tabs of the browser', async ({
  context,
}) => {
  const kit = await context.newPage();
  await kit.goto('/kit');
  await expect(kit.getByRole('heading', { name: 'UI kit' })).toBeVisible();
  const admin = await context.newPage();
  await admin.goto('/admin');
  await admin.getByRole('button', { name: 'HU', exact: true }).click();
  await expect(kit.getByRole('heading', { name: 'UI-készlet' })).toBeVisible();
  await expect(kit.locator('html')).toHaveAttribute('lang', 'hu');
  await admin.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(kit.getByRole('heading', { name: 'UI kit' })).toBeVisible();
});
