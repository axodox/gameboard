import { expect, test } from '@playwright/test';
import { createEvent, renameEvent, signInTeamElsewhere, storeTeamSession } from '../support/server';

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
    await expect(page.getByText('Signed in as Team Orange')).toBeVisible();
    await expect(page.getByText('Friday team building · Team')).toBeVisible();

    await context.setOffline(true);
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Reconnecting…');
    await expect(popup).toContainText('Scores you entered are kept on the phone');
    await expect(popup).toContainText(/Attempt \d+ · (retrying in \d+ s|connecting…)/);

    await renameEvent(baseURL!, event, 'Friday games');
    await context.setOffline(false);
    await expect(popup).toBeHidden();
    await expect(page.getByText('Friday games · Team')).toBeVisible();
  });

  test('a phone signed out by another phone of the team says so and offers to sign in again', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByText('Signed in as Team Orange')).toBeVisible();

    await signInTeamElsewhere(baseURL!, event.eventId, event.orange.teamId, '111111');
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Signed in on another phone');
    await expect(popup).toContainText('Team Orange was opened on another phone with the team PIN');

    await popup.getByRole('button', { name: 'Sign in again' }).tap();
    await expect(popup).toBeHidden();
    await expect(page.getByText('Signed in as Team Orange')).toBeHidden();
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
  });
});
