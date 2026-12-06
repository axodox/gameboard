import { expect, Page, test } from '@playwright/test';
import { touchDrag } from '../support/server';

/** The shared phone controls on the UI kit page, with a finger, on the phone sizes of the event. */
for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  test.describe(`phone controls at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    const sliders = (page: Page) => page.locator('app-slide-to-confirm');
    const knob = (page: Page, index: number) => sliders(page).nth(index).getByRole('slider');

    test.beforeEach(async ({ page }) => {
      await page.goto('/kit');
      await expect(page.getByRole('heading', { name: 'UI kit' })).toBeVisible();
    });

    test('a slide counts only when the knob reaches the end', async ({ page }) => {
      const width = (await sliders(page).first().boundingBox())!.width;
      await touchDrag(page, knob(page, 0), width / 2);
      await expect(knob(page, 0)).toHaveAttribute('aria-valuenow', '0');
      await expect(sliders(page).first()).toContainText('Slide to approve');

      await touchDrag(page, knob(page, 0), width);
      await expect(knob(page, 0)).toHaveAttribute('aria-valuenow', '100');
      await expect(sliders(page).first()).toContainText('Confirmed');

      // The reject slider goes the other way, also only to the end
      await touchDrag(page, knob(page, 1), width);
      await expect(knob(page, 1)).toHaveAttribute('aria-valuenow', '0');
      await touchDrag(page, knob(page, 1), -10);
      await expect(knob(page, 1)).toHaveAttribute('aria-valuenow', '0');
      await touchDrag(page, knob(page, 1), -width / 2);
      await expect(knob(page, 1)).toHaveAttribute('aria-valuenow', '0');
      await expect(sliders(page).nth(1)).toContainText('Slide to reject');
      await touchDrag(page, knob(page, 1), -width);
      await expect(knob(page, 1)).toHaveAttribute('aria-valuenow', '100');

      // A finished slide cannot be slid again until it is reset
      await touchDrag(page, knob(page, 0), -width);
      await expect(knob(page, 0)).toHaveAttribute('aria-valuenow', '100');
      // Chromium may take the first tap after a drag as the end of a fling: the reset is tapped until it works
      await expect(async () => {
        await page.getByRole('button', { name: 'Reset the sliders' }).tap();
        await expect(knob(page, 0)).toHaveAttribute('aria-valuenow', '0', { timeout: 1000 });
      }).toPass();
      await expect(knob(page, 1)).toHaveAttribute('aria-valuenow', '0');
    });

    test('a tap on the track, or a scroll which starts on it, does not confirm', async ({
      page,
    }) => {
      const track = (await sliders(page).first().boundingBox())!;
      await page.touchscreen.tap(track.x + track.width - 20, track.y + track.height / 2);
      await touchDrag(page, page.locator('.track').first(), track.width);
      await expect(knob(page, 0)).toHaveAttribute('aria-valuenow', '0');
    });

    test('the confirmation sheet runs the action, shows its error, and can be tried again or cancelled', async ({
      page,
    }) => {
      await page.getByRole('checkbox', { name: 'The next confirmation fails' }).tap();
      await page.getByRole('button', { name: 'Open a confirmation sheet' }).tap();
      const sheet = page.getByRole('dialog');
      await expect(sheet).toContainText('Add 5 minutes?');
      await expect(sheet).toContainText('Time left becomes 22:47');

      const width = (await sheet.locator('app-slide-to-confirm').boundingBox())!.width;
      await touchDrag(page, sheet.getByRole('slider'), width);
      // While the action runs, the slider says so (not yet "Confirmed"), and the sheet cannot be closed
      await expect(sheet.locator('app-slide-to-confirm')).toContainText('Sending…');
      await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      await expect(sheet.getByRole('alert')).toContainText('No connection to the Gameboard server');
      await expect(sheet.getByRole('slider')).toHaveAttribute('aria-valuenow', '0');

      await touchDrag(page, sheet.getByRole('slider'), width);
      await expect(sheet).toBeHidden();
      await expect(page.getByText('Last result: confirmed')).toBeVisible();

      await page.getByRole('button', { name: 'Open a confirmation sheet' }).tap();
      await sheet.getByRole('button', { name: 'Cancel' }).tap();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('Last result: cancelled')).toBeVisible();
    });

    test('the PIN keypad takes 6 to 12 digits, and stays at the bottom of the screen', async ({
      page,
    }) => {
      const submit = page.getByRole('button', { name: 'Check PIN' });
      await expect(submit).toBeDisabled();
      for (const digit of '24681')
        await page.getByRole('button', { name: `Digit ${digit}`, exact: true }).tap();
      await expect(page.getByRole('status', { name: '5 digits entered' })).toBeVisible();
      await expect(submit).toBeDisabled();
      await page.getByRole('button', { name: 'Digit 0', exact: true }).tap();
      await page.getByRole('button', { name: 'Delete digit' }).tap();
      await page.getByRole('button', { name: 'Digit 0', exact: true }).tap();
      await expect(submit).toBeEnabled();
      for (let i = 0; i < 6; i++)
        await page.getByRole('button', { name: 'Digit 9', exact: true }).tap();
      await expect(page.getByRole('status', { name: '12 digits entered' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Digit 9', exact: true })).toBeDisabled();
      await submit.tap();
      await expect(page.getByText('Entered 12 digits')).toBeVisible();

      // The footer is fixed: the submit button is on screen and the page content scrolls above it
      const box = (await submit.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(box.y + box.height).toBeGreaterThan(viewport.height - 40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        viewport.width,
      );
    });

    test('quick taps never zoom the page (double tap), pinch zoom stays', async ({ page }) => {
      // iOS zooms on a double tap unless the page only allows panning and pinching
      const touch = await page.evaluate(() => getComputedStyle(document.documentElement).touchAction);
      expect(touch).toBe('manipulation');
      const viewport = page.locator('meta[name="viewport"]');
      await expect(viewport).not.toHaveAttribute('content', /user-scalable|maximum-scale/);
    });

    test('the language switches at once and is kept by this phone', async ({ page }) => {
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByText('3,040 · 1,240 · +100 · −35 · 12:47')).toBeVisible();

      await page.getByRole('button', { name: 'HU', exact: true }).tap();
      await expect(page.getByRole('heading', { name: 'UI-készlet' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'hu');
      await expect(page.getByText('3 040 · 1 240 · +100 · −35 · 12:47')).toBeVisible();
      await page.getByRole('button', { name: 'Megerősítő panel megnyitása' }).tap();
      await expect(page.getByRole('dialog')).toContainText('Hozzáadsz 5 percet?');
      await page.getByRole('button', { name: 'Mégse' }).tap();

      await page.reload();
      await expect(page.getByRole('heading', { name: 'UI-készlet' })).toBeVisible();
      await page.getByRole('button', { name: 'EN', exact: true }).tap();
      await expect(page.getByRole('heading', { name: 'UI kit' })).toBeVisible();
    });
  });
}

/** A phone held sideways: the keypad goes in two rows, so the PIN stays in view above it. */
for (const viewport of [
  { width: 844, height: 390 },
  { width: 740, height: 360 },
]) {
  test.describe(`phone controls at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('the PIN can be seen above the keypad', async ({ page }) => {
      await page.goto('/kit');
      const keypad = page.getByRole('group', { name: 'PIN keypad' });
      const submit = page.getByRole('button', { name: 'Check PIN' });
      await page.getByRole('button', { name: 'Digit 1', exact: true }).tap();
      const dots = page.getByRole('status', { name: '1 digit entered' });
      await dots.scrollIntoViewIfNeeded();

      const dotsBox = (await dots.boundingBox())!;
      const keypadBox = (await keypad.boundingBox())!;
      const submitBox = (await submit.boundingBox())!;
      expect(dotsBox.y).toBeGreaterThanOrEqual(0);
      expect(dotsBox.y + dotsBox.height).toBeLessThanOrEqual(keypadBox.y);
      expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(viewport.height);
      // The scrolling content keeps a usable part of the screen
      const content = (await page.locator('app-phone-layout .content').boundingBox())!;
      expect(content.height).toBeGreaterThan(130);
    });
  });
}
