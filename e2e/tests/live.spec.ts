import { expect, test } from '@playwright/test';
import {
  createEvent,
  renameEvent,
  setEventRemoved,
  signInTeamElsewhere,
  storeTeamSession,
} from '../support/server';

test.describe('live connection of a phone', () => {
  test('a phone which loses the Wi-Fi says so, then catches up with what changed meanwhile', async ({
    page,
    context,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByRole('heading', { name: 'Team Orange' })).toBeVisible();
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();
    await expect(page.locator('.hero .label')).toHaveText('Friday team building');

    await context.setOffline(true);
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Reconnecting…');
    await expect(popup).toContainText('Scores you entered are kept on the phone');
    await expect(popup).toContainText(/Attempt \d+ · (retrying in \d+ s|connecting…)/);

    await renameEvent(baseURL!, event, 'Friday games');
    await context.setOffline(false);
    await expect(popup).toBeHidden();
    await expect(page.locator('.hero .label')).toHaveText('Friday games');
  });

  test('a phone signed out by another phone of the team says so and offers to sign in again', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();

    await signInTeamElsewhere(baseURL!, event.eventId, event.orange.teamId, '111111');
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Signed in on another phone');
    await expect(popup).toContainText('Team Orange was opened on another phone with the team PIN');

    // "Sign in again" opens the PIN entry of the team
    await popup.getByRole('button', { name: 'Sign in again' }).tap();
    await expect(popup).toBeHidden();
    await expect(page.getByText('Enter the team PIN')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Team Orange' })).toBeVisible();
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        `gameboard.session.team.${event.eventId}`,
      ),
    ).toBeNull();
  });

  test('a phone opened again with a session which is no longer valid is told to sign in again', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await signInTeamElsewhere(baseURL!, event.eventId, event.orange.teamId, '111111');
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByRole('alertdialog')).toContainText('Signed in on another phone');
    await expect(page.getByRole('alertdialog')).toContainText(
      'This team was opened on another phone with the team PIN',
    );
  });

  test('a signed out phone reloaded (a restored tab) still names its team', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();
    await signInTeamElsewhere(baseURL!, event.eventId, event.orange.teamId, '111111');
    await expect(page.getByRole('alertdialog')).toContainText('Signed in on another phone');

    await page.reload();
    const text = page.locator('#live-text');
    await expect(text).toHaveText(/^Team Orange was opened on another phone with the team PIN/);
    await page.evaluate(() => localStorage.setItem('gameboard.language', 'hu'));
    await page.reload();
    await expect(text).toHaveText(/^Team Orange: a csapatot megnyitották egy másik telefonon/);
  });

  test('a session which is not valid for the event asks to sign in again, saying why', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    const other = await createEvent(baseURL!);
    for (const token of ['garbage', other.orange.token]) {
      await storeTeamSession(page, event.eventId, token);
      await page.goto(`/team/${event.eventId}`);
      const popup = page.getByRole('alertdialog');
      await expect(popup).toContainText('Signed out');
      await expect(popup).toContainText('This sign in is not valid for this event on this server');
      await expect(popup).not.toContainText('reset the team PIN');
    }
  });

  test('a phone of a removed event finds it again once the organizer restores it', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();

    await setEventRemoved(baseURL!, event, true);
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Event not found');
    const retry = popup.getByRole('button', { name: 'Try again' });
    // The look of the tap is over once its connection closed: it must not find the event restored below (the
    // button's disabled state can come and go between two checks of Playwright)
    const look = page.waitForEvent('websocket');
    await retry.tap();
    const socket = await look;
    if (!socket.isClosed()) await socket.waitForEvent('close');
    await expect(popup).toContainText('Event not found');
    await expect(retry).toBeEnabled();

    // Try again finds it at once
    await setEventRemoved(baseURL!, event, false);
    await retry.tap();
    await expect(popup).toBeHidden({ timeout: 3000 });
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();

    // Without a tap, the phone looks again on its own within 10 s
    await setEventRemoved(baseURL!, event, true);
    await expect(popup).toContainText('Event not found');
    await setEventRemoved(baseURL!, event, false);
    await expect(popup).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();
  });
});
