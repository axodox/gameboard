import { Browser, devices, expect, Locator, Page } from '@playwright/test';
import { api, createEvent, Referee, TeamPhone, TestEvent, touchDrag } from './server';

/** The phone sizes of the event: an iPhone 13 (390 × 844) and a small Android phone (360 × 740). */
export const phoneSizes = {
  large: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
} as const;

/**
 * Another phone, in its own browser context (its own storage, so its own device id and session): a touch emulated
 * Chromium at the iPhone 13 size, or at the given one.
 */
export async function newPhone(
  browser: Browser,
  viewport: { width: number; height: number } = phoneSizes.large,
): Promise<Page> {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    viewport,
    ignoreHTTPSErrors: true,
  });
  return context.newPage();
}

/** Enters a PIN on the keypad. */
export async function enterPin(page: Page, pin: string): Promise<void> {
  for (const digit of pin) await page.getByRole('button', { name: `Digit ${digit}`, exact: true }).tap();
}

/**
 * Completes the slider named `label` of the confirmation sheet with a finger (`dx` < 0 for the sliders which point
 * left), and waits until the sheet closed, which it does once the command ran.
 */
export async function slideSheet(page: Page, label: string | RegExp, dx = 400): Promise<void> {
  await touchDrag(page, page.getByRole('slider', { name: label }), dx);
  await expect(page.getByRole('dialog')).toBeHidden();
}

/**
 * Taps `target` until `done` shows: Chromium may take the first tap after a slide as the end of that gesture (the
 * emulated touch events of the tests; a finger lifts in between).
 */
export async function tapUntil(target: Locator, done: Locator): Promise<void> {
  await expect(async () => {
    if (await target.isVisible()) await target.tap({ timeout: 1000 });
    await expect(done).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Slides the slider of a form (the only one on its screen, as on the team form) to its end. */
export async function slideForm(page: Page): Promise<void> {
  const slider = page.locator('app-slide-to-confirm');
  const width = (await slider.boundingBox())!.width;
  await touchDrag(page, slider.getByRole('slider'), width);
}

/** Taps the button named `name`, which opens a sheet, until the sheet shows (see `tapUntil`). */
export async function openSheet(page: Page, name: string | RegExp): Promise<void> {
  await expect(async () => {
    if (!(await page.getByRole('dialog').isVisible()))
      await page.getByRole('button', { name }).tap({ timeout: 1000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Both teams report "Reach the summit" in the running match: the referee decides Team Orange's first. */
export async function claimSummit(baseURL: string, event: TestEvent, referee: Referee): Promise<void> {
  const match = (await referee.view()).match!;
  const summit = match.game.rules.find((rule) => rule.name === 'Reach the summit')!.id;
  const client = await api(baseURL);
  for (const team of [event.orange, event.blue])
    await new TeamPhone(client, event.eventId, team).claim(match.itemId, summit);
  await client.dispose();
}

/** Opens the referee sign in of a new event (no teams) whose referee PIN is set, on a page without a session. */
export async function openRefereeSignIn(page: Page, baseURL: string): Promise<TestEvent> {
  const event = await createEvent(baseURL, { teams: false });
  await (await Referee.signIn(baseURL, event)).dispose();
  await page.goto(`/referee/${event.eventId}`);
  await expect(page.getByRole('heading', { name: 'Referee sign in' })).toBeVisible();
  return event;
}
