import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createEvent } from '../support/server';

test.describe('routes', () => {
  test('the root opens the library, which lists the events with their links', async ({
    page,
    baseURL,
  }) => {
    const { eventId } = await createEvent(baseURL!);
    await page.goto('/');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Games and events' })).toBeVisible();

    const card = page
      .locator('article')
      .filter({ has: page.locator(`a[href="/screen/${eventId}"]`) });
    await expect(card.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
    await expect(card).toContainText('Team Orange');
    await expect(card.getByRole('link', { name: 'Team link' })).toHaveAttribute(
      'href',
      `/team/${eventId}`,
    );
    await expect(card.getByRole('link', { name: 'Referee link' })).toHaveAttribute(
      'href',
      `/referee/${eventId}`,
    );

    await card.getByRole('link', { name: 'Open scoreboard' }).click();
    await expect(page).toHaveURL(`/screen/${eventId}`);
    await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  });

  test('every screen opens from a link or a reload (the server answers with the app)', async ({
    page,
    baseURL,
  }) => {
    const { eventId } = await createEvent(baseURL!);
    for (const path of [
      `/screen/${eventId}`,
      `/team/${eventId}`,
      `/referee/${eventId}`,
      '/admin',
      '/kit',
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator('h1'), path).toBeVisible();
      await expect(page.getByText('Page not found'), path).toHaveCount(0);
    }
    await page.reload();
    await expect(page.getByRole('heading', { name: 'UI kit' })).toBeVisible();
  });

  test('a wrong address shows the page not found', async ({ page }) => {
    for (const path of ['/screen/not-an-event', '/team', '/kit/nonsense']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Page not found' }), path).toBeVisible();
    }
  });

  test('an unknown API address, file or page outside the app is a 404, not the app', async ({
    request,
  }) => {
    for (const path of ['/api/unknown', '/missing.js', '/nonsense/page'])
      expect((await request.get(path)).status(), path).toBe(404);
  });

  test('the scoreboard of an event which does not exist says so and links to the library', async ({
    page,
  }) => {
    await page.goto(`/screen/${randomUUID()}`);
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Event not found');
    await dialog.getByRole('link', { name: 'Games and events' }).click();
    await expect(page).toHaveURL(/\/admin$/);
  });
});
