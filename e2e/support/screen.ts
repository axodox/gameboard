import { expect, Locator, Page } from '@playwright/test';

/**
 * A browser whose big screens have the effects switched off (as `?effects=off` keeps it on the device), for the
 * origins of the test servers: the tests start with it (`playwright.config.ts`), all but those of the effects, which
 * check what the browser draws itself (`effects.spec.ts`). The screens then show the gradient which stands in for the
 * particles: a build machine without a GPU draws WebGL in software, slowly enough to starve the other tests.
 */
export function effectsOff(...origins: string[]) {
  return {
    cookies: [],
    origins: origins.map((origin) => ({
      origin,
      localStorage: [{ name: 'gameboard.effects', value: 'off' }],
    })),
  };
}

/** The big screen sizes of the event: 16:9, 21:9 and 4:3. The HUD is laid out for 1920×1080. */
export const screenSizes = [
  { width: 1920, height: 1080, scale: 1 },
  { width: 2560, height: 1080, scale: 1 },
  { width: 1600, height: 1200, scale: 1600 / 1920 },
];

/**
 * Moves the page's clock a minute and a second ahead, so the result of a certified match gives way to the break or
 * "Starting soon" (it stays for a minute on the big screen), and waits until `next` shows. The clock keeps running
 * from there, so the countdowns, hot seat rounds and break timers still move. A view the server pushes meanwhile
 * sets the page back to the server's time (the screen follows the server's clock), so the skip is repeated until
 * `next` shows.
 */
export async function skipMinute(page: Page, next: Locator): Promise<void> {
  await expect(async () => {
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now + 61_000);
    await expect(next).toBeVisible({ timeout: 2000 });
  }).toPass();
}

/** The page fills the screen exactly: nothing scrolls, nothing sticks out. */
export async function expectNoScrolling(page: Page, width: number, height: number): Promise<void> {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(size).toEqual({ width, height });
}
