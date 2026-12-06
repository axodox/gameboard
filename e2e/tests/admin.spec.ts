import { expect, Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { adminPin, adminToken, api, createEvent } from '../support/server';

/** A name no other test uses: the tests share the server, so the pages list the games of all of them. */
const unique = (name: string) => `${name} ${randomUUID().slice(0, 6)}`;

/** Unlocks editing in this browser with the admin session of the API (no sign in through the page). */
async function storeAdminSession(page: Page, token: string): Promise<void> {
  await page.goto('/kit');
  await page.evaluate((value) => localStorage.setItem('gameboard.session.admin', value), token);
}

/** The admin session of the test server (the admin PIN is set by the first test which needs it). */
async function sessionToken(baseURL: string): Promise<string> {
  const client = await api(baseURL);
  const token = await adminToken(client);
  await client.dispose();
  return token;
}

test.describe('the games and events page', () => {
  test('is read only until editing is unlocked, in every tab, until it is locked', async ({
    page,
    baseURL,
  }) => {
    await sessionToken(baseURL!);
    await page.goto('/admin');
    await expect(page.getByText('Read only')).toBeVisible();
    await expect(page.getByRole('link', { name: '+ New game' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Unlock editing' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Admin PIN').fill(adminPin);
    await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByText('Editing unlocked')).toBeVisible();
    await expect(page.getByRole('link', { name: '+ New game' })).toBeVisible();

    // Another tab of the browser is unlocked too, and follows the lock
    const other = await page.context().newPage();
    await other.goto('/admin');
    await expect(other.getByText('Editing unlocked')).toBeVisible();
    await other.reload();
    await expect(other.getByText('Editing unlocked')).toBeVisible();
    await page.getByRole('button', { name: 'Lock' }).click();
    await expect(page.getByText('Read only')).toBeVisible();
    await expect(other.getByText('Read only')).toBeVisible();
  });

  test('switches the language', async ({ page }) => {
    await page.goto('/admin');
    await page.getByRole('button', { name: 'HU' }).click();
    await expect(page.getByRole('heading', { name: 'Játékok és események' })).toBeVisible();
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.getByRole('heading', { name: 'Games and events' })).toBeVisible();
  });
});

test('a game, a template made of it, and an event started from the template', async ({
  page,
  baseURL,
}) => {
  await storeAdminSession(page, await sessionToken(baseURL!));
  const gameName = unique('Kart cup');
  const templateName = unique('Kart night');

  // The game: its address becomes its id once saved
  await page.goto('/admin');
  await page.getByRole('link', { name: '+ New game' }).click();
  await expect(page.getByRole('heading', { name: 'New game' })).toBeVisible();
  await page.locator('.general').getByLabel('Name').fill(gameName);
  await page.getByRole('button', { name: '+ Add rule' }).click();
  await page.locator('.rule-editor').getByLabel('Name').fill('Laps');
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/games\/[0-9a-f-]{36}$/);

  // The template: two matches and a break, the second match with rules of its own
  await page.goto('/admin/templates/new');
  await page.getByLabel('Name').fill(templateName);
  await page.getByRole('button', { name: `Add ${gameName}` }).click();
  await page.getByRole('button', { name: 'Add a 10 minute break' }).click();
  await page.getByRole('button', { name: `Add ${gameName}` }).click();
  await expect(page.getByText('2 matches · 1 break')).toBeVisible();
  // The break moves to the end with the arrow keys
  await page.getByRole('button', { name: 'Move Break (arrow keys)' }).press('ArrowDown');
  await expect(page.locator('app-agenda-list .title')).toHaveText([
    `Match 1 · ${gameName}`,
    `Match 2 · ${gameName}`,
    'Break',
  ]);
  await page.getByRole('button', { name: 'Edit rules' }).nth(1).click();
  await expect(page).toHaveURL(/\?rules=/);
  const rules = page.getByRole('dialog');
  await expect(
    rules.getByRole('heading', { name: `Rules of Match 2 · ${gameName}` }),
  ).toBeVisible();
  await rules.locator('.general').getByLabel('Name').fill('Kart final');
  await rules.getByRole('button', { name: 'Done' }).click();
  await expect(page).not.toHaveURL(/rules=/);
  await expect(page.locator('app-agenda-list .title').nth(1)).toHaveText('Match 2 · Kart final');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // Starting it creates the event, whose welcome page the banner links to
  await page.getByRole('button', { name: 'Start event' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start event' }).click();
  await expect(page.getByText(`“${templateName}” was created`)).toBeVisible();
  await page.getByRole('link', { name: 'Open welcome screen' }).click();
  await expect(page).toHaveURL(/\/screen\/[0-9a-f-]{36}$/);
  await expect(page.getByText(templateName).first()).toBeVisible();

  // The games and events page lists all three
  await page.goto('/admin');
  await expect(page.locator('.game h3', { hasText: gameName })).toBeVisible();
  await expect(page.locator('.template h3', { hasText: templateName })).toBeVisible();
  await expect(page.locator('.event h3', { hasText: templateName })).toBeVisible();
});

test('removing is undone with Restore', async ({ page, baseURL }) => {
  await storeAdminSession(page, await sessionToken(baseURL!));
  const name = unique('Old game');
  await page.goto('/admin/games/new');
  await page.locator('.general').getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page).toHaveURL(/\/admin\/games\/[0-9a-f-]{36}$/);

  await page.goto('/admin');
  await page.getByRole('button', { name: `Remove ${name}` }).click();
  await expect(page.locator('.game h3', { hasText: name })).toHaveCount(0);
  await page.getByRole('button', { name: /Show removed games/ }).click();
  await expect(page.locator('.game.removed h3', { hasText: name })).toBeVisible();
  await page.getByRole('button', { name: `Restore ${name}` }).click();
  await expect(page.locator('.game:not(.removed) h3', { hasText: name })).toBeVisible();
});

test('an editor asks before unsaved changes are left', async ({ page, baseURL }) => {
  await storeAdminSession(page, await sessionToken(baseURL!));
  await page.goto('/admin');
  await page.getByRole('link', { name: '+ New game' }).click();
  await page.locator('.general').getByLabel('Name').fill('Unsaved');
  await page.getByRole('link', { name: 'Back to games and events' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/admin\/games\/new$/);
  await page.getByRole('link', { name: 'Back to games and events' }).click();
  await dialog.getByRole('button', { name: 'Discard and leave' }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('a started event: its details, its agenda and the PINs', async ({ page, baseURL }) => {
  const event = await createEvent(baseURL!);
  await storeAdminSession(page, event.adminToken);
  const name = unique('Friday cup');
  await page.goto(`/admin/events/${event.eventId}`);
  await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  await expect(page.locator('app-agenda-list .title')).toHaveText([
    'Match 1 · Quick race',
    'Break · 10 min',
    'Match 2 · Free for all',
  ]);

  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Remove Break · 10 min' }).click();
  await page.getByRole('button', { name: 'Add a 5 minute break' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved · the big screen is updated')).toBeVisible();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.locator('app-agenda-list .title')).toHaveText([
    'Match 1 · Quick race',
    'Match 2 · Free for all',
    'Break · 5 min',
  ]);
  // Kept by the server
  await page.reload();
  await expect(page.locator('app-agenda-list .title')).toHaveText([
    'Match 1 · Quick race',
    'Match 2 · Free for all',
    'Break · 5 min',
  ]);

  // A forgotten team PIN is reset: the team waits for a phone to set a new one
  await page.getByRole('button', { name: 'Reset the PIN of Team Blue' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset PIN' }).click();
  await expect(page.getByText('PIN reset · waiting for a phone to set a new one')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset the PIN of Team Blue' })).toBeDisabled();
});
