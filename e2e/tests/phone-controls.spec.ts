import { expect, Locator, Page, test } from '@playwright/test';
import {
  api,
  refereePin,
  runningMatch,
  signInRefereeElsewhere,
  TeamPhone,
  touchDrag,
} from '../support/server';
import {
  claimSummit,
  enterPin,
  openRefereeSignIn,
  openSheet,
  phoneSizes,
  tapUntil,
} from '../support/phone';

/**
 * The shared phone controls (slide to confirm, the confirmation sheet, the PIN keypad, the fixed footer, the language
 * and its number formats) with a finger, on the phone sizes of the event, on the referee screens which use them.
 * The mouse and the keyboard are in `desktop.spec.ts`; the team screens use the same controls (`team.spec.ts`).
 */

/** The sliders of the claim card: approve (to the right) and reject (to the left), and their knobs. */
const approveSlider = (page: Page) => page.locator('app-claims .approve');
const rejectSlider = (page: Page) => page.locator('app-claims .reject');
const knob = (slider: Locator) => slider.getByRole('slider');

for (const viewport of [phoneSizes.large, phoneSizes.small]) {
  test.describe(`phone controls at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('a slide counts only when the knob reaches the end', async ({ page, baseURL }) => {
      const { event, referee } = await runningMatch(page, baseURL!);
      await claimSummit(baseURL!, event, referee);
      await page.goto(`/referee/${event.eventId}`);
      await expect(page.getByText('Team Orange reports: Reach the summit')).toBeVisible();
      const approve = approveSlider(page);
      const reject = rejectSlider(page);
      const width = (await approve.boundingBox())!.width;

      await touchDrag(page, knob(approve), width / 2);
      await expect(knob(approve)).toHaveAttribute('aria-valuenow', '0');
      await expect(approve).toContainText('Slide to approve');

      // The reject slider goes the other way, also only to the end
      await touchDrag(page, knob(reject), width);
      await expect(knob(reject)).toHaveAttribute('aria-valuenow', '0');
      await touchDrag(page, knob(reject), -10);
      await expect(knob(reject)).toHaveAttribute('aria-valuenow', '0');
      await touchDrag(page, knob(reject), -width / 2);
      await expect(knob(reject)).toHaveAttribute('aria-valuenow', '0');
      await expect(reject).toContainText('Slide to reject');
      await expect(page.locator('.last')).toHaveCount(0);

      // While the approval is on its way, the finished slide cannot be slid back, and the reject slider waits
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      await page.route('**/referee/claims/*', async (route) => {
        await held;
        await route.continue();
      });
      await touchDrag(page, knob(approve), width);
      await expect(knob(approve)).toHaveAttribute('aria-valuenow', '100');
      await expect(approve).toContainText('Sending…');
      await expect(knob(reject)).toHaveAttribute('aria-disabled', 'true');
      await touchDrag(page, knob(approve), -width);
      await expect(knob(approve)).toHaveAttribute('aria-valuenow', '100');
      answer();
      await expect(page.locator('.last')).toContainText('Approved · Team Orange · Reach the summit');
      await page.unroute('**/referee/claims/*');

      // The next claim starts with both knobs back at their start
      await expect(page.getByText('Team Blue reports: Reach the summit')).toBeVisible();
      await expect(knob(approve)).toHaveAttribute('aria-valuenow', '0');
      await expect(knob(reject)).toHaveAttribute('aria-valuenow', '0');
      await touchDrag(page, knob(reject), -width);
      await expect(page.locator('.last')).toContainText('Rejected · Team Blue · Reach the summit');
    });

    test('a tap on the track, or a scroll which starts on it, does not confirm', async ({
      page,
      baseURL,
    }) => {
      const { event, referee } = await runningMatch(page, baseURL!);
      await claimSummit(baseURL!, event, referee);
      await page.goto(`/referee/${event.eventId}`);
      const approve = approveSlider(page);
      await approve.scrollIntoViewIfNeeded();
      const track = (await approve.boundingBox())!;
      await page.touchscreen.tap(track.x + track.width - 20, track.y + track.height / 2);
      await touchDrag(page, approve.locator('.track'), track.width);
      await expect(knob(approve)).toHaveAttribute('aria-valuenow', '0');
      await expect(page.getByText('Team Orange reports: Reach the summit')).toBeVisible();
      await expect(page.locator('.last')).toHaveCount(0);
    });

    test('the confirmation sheet runs the action, shows its error, and can be tried again or cancelled', async ({
      page,
      baseURL,
    }) => {
      const { event } = await runningMatch(page, baseURL!);
      await page.goto(`/referee/${event.eventId}`);
      await expect(page.getByText('20:00 planned · no extension')).toBeVisible();

      // The Wi-Fi is gone while the command is sent: the phone tries for a while, then says so
      await page.route('**/referee/match/time', (route) => route.abort('internetdisconnected'));
      await openSheet(page, '+5 min');
      const sheet = page.getByRole('dialog');
      await expect(sheet).toContainText('Add 5 min?');
      await expect(sheet).toContainText(/Time left becomes \d+:\d\d, the match ends at/);
      const slider = sheet.locator('app-slide-to-confirm');
      const width = (await slider.boundingBox())!.width;
      await touchDrag(page, sheet.getByRole('slider'), width);
      // While the action runs, the slider says so (not yet "Confirmed"), and the sheet cannot be closed
      await expect(slider).toContainText('Sending…');
      await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      await expect(sheet.getByRole('alert')).toContainText('No connection to the Gameboard server', {
        timeout: 30_000,
      });
      await expect(sheet.getByRole('slider')).toHaveAttribute('aria-valuenow', '0');

      // Back online: the second slide runs it
      await page.unroute('**/referee/match/time');
      await touchDrag(page, sheet.getByRole('slider'), width);
      await expect(sheet).toBeHidden();
      await expect(page.getByText('20:00 planned · extended +5:00')).toBeVisible();

      // Cancelled: nothing changes
      await openSheet(page, '+5 min');
      await sheet.getByRole('button', { name: 'Cancel' }).tap();
      await expect(sheet).toBeHidden();
      await expect(page.getByText('20:00 planned · extended +5:00')).toBeVisible();
    });

    test('the PIN keypad takes 6 to 12 digits, and stays at the bottom of the screen', async ({
      page,
      baseURL,
    }) => {
      await openRefereeSignIn(page, baseURL!);
      const submit = page.getByRole('button', { name: 'Sign in', exact: true });
      await expect(submit).toBeDisabled();
      await enterPin(page, '24681');
      await expect(page.getByRole('status', { name: '5 digits entered' })).toBeVisible();
      await expect(submit).toBeDisabled();
      await page.getByRole('button', { name: 'Digit 0', exact: true }).tap();
      await page.getByRole('button', { name: 'Delete digit' }).tap();
      await page.getByRole('button', { name: 'Digit 0', exact: true }).tap();
      await expect(submit).toBeEnabled();
      await enterPin(page, '999999');
      await expect(page.getByRole('status', { name: '12 digits entered' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Digit 9', exact: true })).toBeDisabled();
      await submit.tap();
      await expect(page.getByText('Wrong PIN · 4 attempts left')).toBeVisible();

      // The footer is fixed: the submit button is on screen and the page content scrolls above it
      const box = (await submit.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(box.y + box.height).toBeGreaterThan(viewport.height - 40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        viewport.width,
      );
    });

    test('quick taps never zoom the page (double tap), pinch zoom stays', async ({ page, baseURL }) => {
      await openRefereeSignIn(page, baseURL!);
      // iOS zooms on a double tap unless the page only allows panning and pinching
      const touch = await page.evaluate(() => getComputedStyle(document.documentElement).touchAction);
      expect(touch).toBe('manipulation');
      const meta = page.locator('meta[name="viewport"]');
      await expect(meta).not.toHaveAttribute('content', /user-scalable|maximum-scale/);
    });

    test('the language switches at once and is kept by this phone, numbers included', async ({
      page,
      baseURL,
    }) => {
      // Team Orange reached the summit (1,200 and the first team bonus), Team Blue fell off once (−20)
      const { event, referee } = await runningMatch(page, baseURL!, {
        actions: true,
        summitPoints: 1200,
      });
      await claimSummit(baseURL!, event, referee);
      const view = await referee.view();
      const orangeClaim = view.referee.claims.find((claim) => claim.teamId === event.orange.teamId)!;
      await referee.send('PUT', `/claims/${orangeClaim.entryId}`, { approve: true });
      const fell = view.match!.game.rules.find((rule) => rule.name === 'Fell off')!.id;
      const client = await api(baseURL!);
      await new TeamPhone(client, event.eventId, event.blue).score(view.match!.itemId, fell);
      await client.dispose();

      const scores = page.locator('app-score-line .score');
      await page.goto(`/referee/${event.eventId}`);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(scores).toHaveText(['1,300', '−20']);
      await page.getByRole('button', { name: 'Show team reports' }).tap();
      await expect(page.locator('.reports')).toContainText('+1,200');

      // Signed out by another phone: the sign in, where the language is picked
      await signInRefereeElsewhere(baseURL!, event.eventId);
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign in again' }).tap();
      await expect(page.getByRole('heading', { name: 'Referee sign in' })).toBeVisible();
      await page.getByRole('button', { name: 'HU', exact: true }).tap();
      await expect(page.getByRole('heading', { name: 'Játékvezetői belépés' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'hu');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Játékvezetői belépés' })).toBeVisible();

      for (const digit of refereePin)
        await page.getByRole('button', { name: `Számjegy: ${digit}`, exact: true }).tap();
      await page.getByRole('button', { name: 'Belépés', exact: true }).tap();
      await tapUntil(
        page.getByRole('button', { name: 'Tovább a játékvezetői vezérlőhöz' }),
        page.getByText('Hátralévő idő'),
      );
      await expect(scores).toHaveText(['1 300', '−20']);
      await page.getByRole('button', { name: 'Csapatjelentések mutatása' }).tap();
      await expect(page.locator('.reports')).toContainText('+1 200');
      await openSheet(page, '+5 perc');
      await expect(page.getByRole('dialog')).toContainText('Hozzáadsz 5 percet?');
      await page.getByRole('button', { name: 'Mégse' }).tap();
      await expect(page.getByRole('dialog')).toBeHidden();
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

    test('the PIN can be seen above the keypad', async ({ page, baseURL }) => {
      await openRefereeSignIn(page, baseURL!);
      const keypad = page.getByRole('group', { name: 'PIN keypad' });
      const submit = page.getByRole('button', { name: 'Sign in', exact: true });
      await page.getByRole('button', { name: 'Digit 1', exact: true }).tap();
      const dots = page.getByRole('status', { name: '1 digit entered' });
      // The whole page scrolls on a short screen, the footer at its end: scrolled down to the submit button, as
      // when the PIN is entered, the PIN is still in view
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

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
