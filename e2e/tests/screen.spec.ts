import { expect, test } from '@playwright/test';
import { createEvent, renameEvent } from '../support/server';

/** The big screen sizes of the event: 16:9, 21:9 and 4:3. The HUD is laid out for 1920×1080. */
const screens = [
  { width: 1920, height: 1080, scale: 1 },
  { width: 2560, height: 1080, scale: 1 },
  { width: 1600, height: 1200, scale: 1600 / 1920 },
];

for (const { width, height, scale } of screens) {
  test.describe(`big screen at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the HUD scales to the screen, fills it and never scrolls', async ({ page, baseURL }) => {
      const event = await createEvent(baseURL!);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
      await expect(page.getByText('Team Orange')).toBeVisible();
      await expect(page.getByText('Before the event')).toBeVisible();

      const fontSize = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
      expect(fontSize).toBeCloseTo(16 * scale, 1);
      const stage = (await page.locator('app-hud-stage').boundingBox())!;
      expect(stage).toEqual({ x: 0, y: 0, width, height });
      // The title is 4.5rem: 72 px on the reference screen
      const title = (await page
        .getByRole('heading', { name: 'Friday team building' })
        .boundingBox())!;
      expect(title.height).toBeCloseTo(72 * scale, -1);
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      expect(size).toEqual({ width, height });
      // The footer stays on the screen
      const footer = (await page.getByText('Before the event').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThanOrEqual(height);
    });

    test('the screen follows the event live, and shows when it lost the server', async ({
      page,
      context,
      baseURL,
    }) => {
      const event = await createEvent(baseURL!);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
      await renameEvent(baseURL!, event, 'Friday games');
      await expect(page.getByRole('heading', { name: 'Friday games' })).toBeVisible();

      await context.setOffline(true);
      const popup = page.getByRole('alertdialog');
      await expect(popup).toContainText(
        'The scoreboard lost its connection to the Gameboard server',
      );
      const panel = (await popup.locator('.panel').boundingBox())!;
      expect(panel.x).toBeGreaterThan(0);
      expect(panel.x + panel.width).toBeLessThan(width);
      expect(panel.width).toBeCloseTo(620 * scale, -1);

      await renameEvent(baseURL!, event, 'Friday finals');
      await context.setOffline(false);
      await expect(popup).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Friday finals' })).toBeVisible();
    });
  });
}
