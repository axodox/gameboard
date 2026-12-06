import { expect, Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { adminPin, adminToken, api, createEvent, openSite } from '../support/server';

/** A name no other test uses: the tests share the server, so the pages list the games of all of them. */
const unique = (name: string) => `${name} ${randomUUID().slice(0, 6)}`;

/** Unlocks editing in this browser with the admin session of the API (no sign in through the page). */
async function storeAdminSession(page: Page, token: string): Promise<void> {
  await openSite(page);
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

test('a new game edited while its first save is sent gets its address without asking', async ({
  page,
  baseURL,
}) => {
  await storeAdminSession(page, await sessionToken(baseURL!));
  await page.goto('/admin/games/new');
  await page.locator('.general').getByLabel('Name').fill(unique('Slow save'));
  // The answer takes a while; the description is typed meanwhile
  await page.route('**/api/admin/games/*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saving…')).toBeVisible();
  await page.locator('.general').getByLabel('Description').fill('Typed while saving');
  await expect(page).toHaveURL(/\/admin\/games\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.unroute('**/api/admin/games/*');
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.general').getByLabel('Description')).toHaveValue('Typed while saving');
});

test('a game saved in another window meanwhile is not overwritten without asking', async ({
  page,
  baseURL,
}) => {
  const event = await createEvent(baseURL!, { teams: false });
  await storeAdminSession(page, event.adminToken);
  const other = await page.context().newPage();
  const url = `/admin/games/${event.gameId}`;
  await page.goto(url);
  await other.goto(url);
  await expect(other.locator('.general').getByLabel('Name')).toHaveValue('Quick race');

  // Window A renames it; window B, opened before, saves its description
  await page.locator('.general').getByLabel('Name').fill('Quick race (A)');
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await other.locator('.general').getByLabel('Description').fill('Edited in B');
  await other.getByRole('button', { name: 'Save game' }).click();
  await expect(other.getByText('This game was saved in another window meanwhile.')).toBeVisible();

  // B loads A's version: A's rename stays
  await other.getByRole('button', { name: 'Load the saved version' }).click();
  await expect(other.locator('.general').getByLabel('Name')).toHaveValue('Quick race (A)');
  await expect(other.locator('.general').getByLabel('Description')).toHaveValue('A short race');

  // Or B saves over it on purpose
  await page.locator('.general').getByLabel('Name').fill('Quick race (A2)');
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await other.locator('.general').getByLabel('Description').fill('Edited in B');
  await other.getByRole('button', { name: 'Save game' }).click();
  await other.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(other.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.general').getByLabel('Name')).toHaveValue('Quick race (A)');
  await expect(page.locator('.general').getByLabel('Description')).toHaveValue('Edited in B');
});

test('a template saved in another window meanwhile is not overwritten without asking', async ({
  page,
  baseURL,
}) => {
  const event = await createEvent(baseURL!, { teams: false });
  await storeAdminSession(page, event.adminToken);
  const other = await page.context().newPage();
  const url = `/admin/templates/${event.templateId}`;
  await page.goto(url);
  await other.goto(url);
  await expect(other.getByLabel('Name')).toHaveValue('Friday team building');
  await page.getByLabel('Name').fill('Friday team building (A)');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await other.getByLabel('Description').fill('Edited in B');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    other.getByText('This event template was saved in another window meanwhile.'),
  ).toBeVisible();
  await other.getByRole('button', { name: 'Load the saved version' }).click();
  await expect(other.getByLabel('Name')).toHaveValue('Friday team building (A)');
});

test('two windows managing an event keep the details of each other', async ({ page, baseURL }) => {
  const event = await createEvent(baseURL!, { teams: false });
  await storeAdminSession(page, event.adminToken);
  const other = await page.context().newPage();
  const url = `/admin/events/${event.eventId}`;
  await page.goto(url);
  await other.goto(url);
  await other.getByLabel('Description').fill('Edited in the second window.');
  await page.getByLabel('Name').fill('Friday team building (A)');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved · the big screen is updated')).toBeVisible();
  // The second window's untouched name follows; its save keeps it
  await expect(other.getByLabel('Name')).toHaveValue('Friday team building (A)');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(other.getByText('Saved · the big screen is updated')).toBeVisible();
  await expect(page.getByLabel('Description')).toHaveValue('Edited in the second window.');

  // The same name saved again by the first window, after another window changed it, is saved again
  await other.getByLabel('Name').fill('Friday team building');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Friday team building');
  await page.getByLabel('Name').fill('Friday team building (A)');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved · the big screen is updated')).toBeVisible();
  await expect(other.getByLabel('Name')).toHaveValue('Friday team building (A)');
});

test('a streak whose action became negative asks for another one', async ({ page, baseURL }) => {
  await storeAdminSession(page, await sessionToken(baseURL!));
  await page.goto('/admin/games/new');
  await page.locator('.general').getByLabel('Name').fill(unique('Streaks'));
  const ruleName = page.locator('.rule-editor').getByLabel('Name');
  const type = (name: string) => page.locator('.rule-editor .type', { hasText: name }).click();
  await page.getByRole('button', { name: '+ Add rule' }).click();
  await ruleName.fill('Coins');
  await type('Positive action');
  await page.getByRole('button', { name: '+ Add rule' }).click();
  await ruleName.fill('Enemies');
  await type('Positive action');
  await page.getByRole('button', { name: '+ Add rule' }).click();
  await ruleName.fill('Enemy streak');
  await type('Streak');
  const action = page.getByLabel('Action the streak counts');
  await action.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.rule-list .rule-desc', { hasText: 'Enemies within' })).toBeVisible();

  // Enemies becomes a negative action: the streak asks for another one, and Coins can be picked with the keyboard
  await page.locator('.rule-list .rule', { hasText: 'Enemies' }).first().click();
  await type('Negative action');
  await page.locator('.rule-list .rule', { hasText: 'Enemy streak' }).click();
  await expect(action.locator('option:checked')).toHaveText('(pick an action)');
  await action.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.rule-list .rule-desc', { hasText: 'Coins within' })).toBeVisible();
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('the rules of a game are reordered with the keyboard and by dragging', async ({
  page,
  baseURL,
}) => {
  // The game of a new event: Reach the summit, Coins, Fell off
  const event = await createEvent(baseURL!, { teams: false, actions: true });
  await storeAdminSession(page, event.adminToken);
  await page.goto(`/admin/games/${event.gameId}`);
  const names = page.locator('.rule-list .rule-name');
  await expect(names).toHaveText(['Reach the summit', 'Coins', 'Fell off']);

  // The arrow keys on a handle move its rule, the focus stays with it
  const fellOff = page.getByRole('button', { name: 'Move Fell off (arrow keys)' });
  await fellOff.press('ArrowUp');
  await expect(names).toHaveText(['Reach the summit', 'Fell off', 'Coins']);
  await expect(fellOff).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(names).toHaveText(['Fell off', 'Reach the summit', 'Coins']);
  await expect(fellOff).toBeFocused();

  // Coins dragged by its handle to the top, at the pace of a hand
  const grip = (await page.getByRole('button', { name: 'Move Coins (arrow keys)' }).boundingBox())!;
  const first = (await page.locator('.rule-list .rule-row').first().boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, first.y + first.height / 2, { steps: 20 });
  await page.mouse.move(grip.x + grip.width / 2, first.y + 4, { steps: 5 });
  await page.mouse.up();
  await expect(names).toHaveText(['Coins', 'Fell off', 'Reach the summit']);
  // Selecting is the row's own button, apart from the handle
  await expect(page.locator('.rule-editor').getByLabel('Name')).toHaveValue('Reach the summit');

  // The order is saved with the game
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(names).toHaveText(['Coins', 'Fell off', 'Reach the summit']);
});

test.describe('on phones', () => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    for (const language of ['EN', 'HU']) {
      test(`the admin pages fit ${size.width} px in ${language}`, async ({ page, baseURL }) => {
        const event = await createEvent(baseURL!);
        await storeAdminSession(page, event.adminToken);
        await page.setViewportSize(size);
        await page.goto('/admin');
        await page.getByRole('button', { name: language, exact: true }).click();
        for (const url of [
          '/admin',
          `/admin/games/${event.gameId}`,
          `/admin/templates/${event.templateId}`,
          `/admin/events/${event.eventId}`,
        ]) {
          await page.goto(url);
          await expect(page.locator('h1')).not.toHaveText('');
          await expect(page.locator('.loading')).toHaveCount(0);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${url} is wider than the screen`).toBeLessThanOrEqual(0);
        }
      });
    }
  }
});
