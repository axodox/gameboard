import { expect, Page } from '@playwright/test';

/** The big screen sizes of the event: 16:9, 21:9 and 4:3. The HUD is laid out for 1920×1080. */
export const screenSizes = [
  { width: 1920, height: 1080, scale: 1 },
  { width: 2560, height: 1080, scale: 1 },
  { width: 1600, height: 1200, scale: 1600 / 1920 },
];

/** The page fills the screen exactly: nothing scrolls, nothing sticks out. */
export async function expectNoScrolling(page: Page, width: number, height: number): Promise<void> {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(size).toEqual({ width, height });
}
