import { BrowserContext, chromium, expect, Locator, Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

/** A browser window at a page zoom: its page, and `close`, which closes the browser and removes its profile. */
export interface ZoomedWindow {
  readonly page: Page;
  readonly context: BrowserContext;
  close(): Promise<void>;
}

/**
 * Opens Edge with a window of `width` × `height` px whose pages are zoomed to `zoom`, the way Ctrl + and − or the
 * browser's settings zoom them: a new profile whose default zoom level is set (Chromium's level x is a zoom of
 * 1.2^x), so the page gets the window divided by the zoom in CSS px and the zoom in its pixel ratio, while the outer
 * size of the window stays the window's own. The effects are off, as on the screens of the other tests.
 */
export async function openZoomed(
  baseURL: string,
  width: number,
  height: number,
  zoom: number,
): Promise<ZoomedWindow> {
  const profile = mkdtempSync(join(tmpdir(), 'gameboard-zoom-'));
  mkdirSync(join(profile, 'Default'));
  const level = Math.log(zoom) / Math.log(1.2);
  writeFileSync(
    join(profile, 'Default', 'Preferences'),
    JSON.stringify({ partition: { default_zoom_level: { x: level } } }),
  );
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'msedge',
    viewport: { width, height },
    baseURL,
    ignoreHTTPSErrors: true,
  });
  await context.addInitScript(() => localStorage.setItem('gameboard.effects', 'off'));
  return {
    page: context.pages()[0] ?? (await context.newPage()),
    context,
    close: async () => {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
