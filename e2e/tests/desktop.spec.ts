import { expect, Page, test } from '@playwright/test';
import { claimSummit, openRefereeSignIn } from '../support/phone';
import { createEvent, refereePin, runningMatch, setEventRemoved } from '../support/server';

/**
 * The shared phone controls with a mouse and a keyboard (a phone screen opened on a laptop), on the referee screens
 * which use them. With a finger: `phone-controls.spec.ts`.
 */
test.describe('phone controls with a mouse and a keyboard', () => {
  /** The live match screen of the referee, with Team Orange's and Team Blue's "Reach the summit" to decide. */
  async function claimsToDecide(page: Page, baseURL: string): Promise<void> {
    const { event, referee } = await runningMatch(page, baseURL);
    await claimSummit(baseURL, event, referee);
    await referee.dispose();
    await page.goto(`/referee/${event.eventId}`);
    await expect(page.getByText('Team Orange reports: Reach the summit')).toBeVisible();
  }

  /** The live match screen of the referee, with no time added yet. */
  async function liveMatch(page: Page, baseURL: string): Promise<void> {
    const { event, referee } = await runningMatch(page, baseURL);
    await referee.dispose();
    await page.goto(`/referee/${event.eventId}`);
    await expect(page.getByText('20:00 planned · no extension')).toBeVisible();
  }

  test('the slider follows the mouse and the arrow keys', async ({ page, baseURL }) => {
    await claimsToDecide(page, baseURL!);
    const approve = page.locator('app-claims .approve');
    const knob = approve.getByRole('slider');
    await approve.scrollIntoViewIfNeeded();
    const track = (await approve.boundingBox())!;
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
    await expect(page.locator('.last')).toContainText('Approved · Team Orange · Reach the summit');

    // The next claim's reject slider, with the keys: they follow its direction, End completes it
    await expect(page.getByText('Team Blue reports: Reach the summit')).toBeVisible();
    const reject = page.locator('app-claims .reject').getByRole('slider');
    await reject.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(reject).toHaveAttribute('aria-valuenow', '25');
    await page.keyboard.press('ArrowRight');
    await expect(reject).toHaveAttribute('aria-valuenow', '0');
    await page.keyboard.press('End');
    await expect(page.locator('.last')).toContainText('Rejected · Team Blue · Reach the summit');
  });

  test('the PIN can be typed, and Enter submits it', async ({ page, baseURL }) => {
    await openRefereeSignIn(page, baseURL!);
    await page.keyboard.type('1234');
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('status', { name: '3 digits entered' })).toBeVisible();
    // Too short: Enter does nothing
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status', { name: '3 digits entered' })).toBeVisible();
    await expect(page.getByText('Wrong PIN')).toHaveCount(0);
    await page.keyboard.type('456');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Wrong PIN · 4 attempts left')).toBeVisible();
    await page.keyboard.type(refereePin);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
  });

  test('the keypad behind a popup takes no keys', async ({ page, baseURL }) => {
    const event = await openRefereeSignIn(page, baseURL!);
    await page.keyboard.type('12');
    await expect(page.getByRole('status', { name: '2 digits entered' })).toBeVisible();

    // The event is removed meanwhile: its popup covers the sign in, and the digits typed then are not taken
    await setEventRemoved(baseURL!, event, true);
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Event not found');
    await page.keyboard.type('5555');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status', { name: '2 digits entered' })).toBeVisible();

    // Restored: the keypad takes them again
    await setEventRemoved(baseURL!, event, false);
    await popup.getByRole('button', { name: 'Try again' }).click();
    await expect(popup).toBeHidden();
    await page.keyboard.type('3');
    await expect(page.getByRole('status', { name: '3 digits entered' })).toBeVisible();
  });

  test('Escape closes the confirmation sheet', async ({ page, baseURL }) => {
    await liveMatch(page, baseURL!);
    await page.getByRole('button', { name: '+5 min' }).click();
    await expect(page.getByRole('dialog')).toContainText('Add 5 min?');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('20:00 planned · no extension')).toBeVisible();
  });

  test('the open sheet takes the focus and the keys, and gives the focus back', async ({
    page,
    baseURL,
  }) => {
    await liveMatch(page, baseURL!);
    const opener = page.getByRole('button', { name: '+5 min' });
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

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.getByText('20:00 planned · no extension')).toBeVisible();
  });
});

test('a language picked in one tab is followed by the other tabs of the browser', async ({
  context,
  baseURL,
}) => {
  const event = await createEvent(baseURL!, { teams: false });
  const team = await context.newPage();
  await team.goto(`/team/${event.eventId}`);
  await expect(team.getByRole('heading', { name: 'Which team are you?' })).toBeVisible();
  const admin = await context.newPage();
  await admin.goto('/admin');
  await admin.getByRole('button', { name: 'HU', exact: true }).click();
  await expect(team.getByRole('heading', { name: 'Melyik csapatban vagy?' })).toBeVisible();
  await expect(team.locator('html')).toHaveAttribute('lang', 'hu');
  await admin.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(team.getByRole('heading', { name: 'Which team are you?' })).toBeVisible();
});
