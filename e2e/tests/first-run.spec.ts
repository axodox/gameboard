import { expect, test } from '@playwright/test';

/**
 * The organizer's first visit, on a server nobody set up yet (its own data folder): the admin PIN, a game with every
 * rule type made in the game editor, a template of it, and the event started from the template. It runs once per
 * server, as the admin PIN can only be set once.
 */
test('first run: the admin PIN, a game with every rule type, a template and its event', async ({ page }) => {
  await page.goto('/admin');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Set the admin PIN' })).toBeVisible();
  const newPin = dialog.getByLabel('New PIN · at least 6 digits');
  const repeat = dialog.getByLabel('Repeat the PIN');
  const set = dialog.getByRole('button', { name: 'Set PIN and unlock' });
  await newPin.fill('12345');
  await repeat.fill('12345');
  await set.click();
  await expect(dialog.getByText('At least 6 digits', { exact: true })).toBeVisible();
  await newPin.fill('123456');
  await repeat.fill('123465');
  await set.click();
  await expect(dialog.getByText('The PINs do not match')).toBeVisible();
  await repeat.fill('123456');
  await set.click();
  await expect(page.getByText('Editing unlocked')).toBeVisible();
  await expect(page.getByText('No games yet. Add the games of the event.')).toBeVisible();

  // A game with one rule of each type
  await page.getByRole('link', { name: '+ New game' }).click();
  await page.locator('.general').getByLabel('Name').fill('Castle siege');
  const editor = page.locator('.rule-editor');
  const addRule = async (name: string, type: RegExp) => {
    await page.getByRole('button', { name: '+ Add rule' }).click();
    await editor.getByLabel('Name').fill(name);
    await editor.getByRole('radio', { name: type }).check();
  };
  await addRule('Capture the flag', /^Objective/);
  await editor.getByRole('button', { name: 'Bigger bonus' }).click();
  await addRule('Reach the castle', /^Finish objective/);
  await addRule('Coins', /^Positive action/);
  await editor.getByRole('switch').check();
  await editor.getByRole('button', { name: 'Higher limit' }).click();
  await addRule('Fell off', /^Negative action/);
  await addRule('Coin rush', /^Streak/);
  await editor.getByLabel('Action the streak counts').selectOption({ label: 'Coins' });
  await editor.getByLabel('Number of actions in the streak').fill('3');
  await editor.getByLabel('Number of actions in the streak').press('Tab');
  const rules = page.locator('.rule-list .rule');
  await expect(rules).toHaveCount(5);
  await expect(rules.filter({ hasText: 'Capture the flag' })).toContainText(/First \+\d+/);
  await expect(rules.filter({ hasText: 'Coins' }).first()).toContainText('Per member');
  await expect(rules.filter({ hasText: 'Coins' }).first()).toContainText(/Max \d+/);
  await expect(rules.filter({ hasText: 'Coin rush' })).toContainText(/3 × Coins within \d+ s/);
  await page.getByRole('button', { name: 'Save game' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // Saved by the server, as typed
  await page.reload();
  await expect(rules).toHaveText([
    /Capture the flag.*Objective/,
    /Reach the castle.*Finish objective/,
    /Coins.*Positive action/,
    /Fell off.*Negative action/,
    /Coin rush.*Streak/,
  ]);
  await expect(rules.filter({ hasText: 'Coin rush' })).toContainText(/3 × Coins within \d+ s/);
  await expect(rules.filter({ hasText: 'Capture the flag' })).toContainText(/First \+\d+/);

  // A template with two matches of it and a break, started as an event
  await page.goto('/admin/templates/new');
  await page.getByLabel('Name').fill('Spring party');
  await page.getByRole('button', { name: 'Add Castle siege' }).click();
  await page.getByRole('button', { name: 'Add a 10 minute break' }).click();
  await page.getByRole('button', { name: 'Add Castle siege' }).click();
  await expect(page.getByText('2 matches · 1 break')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: 'Start event' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start event' }).click();
  await page.getByRole('status').getByRole('link', { name: 'Open welcome screen' }).click();
  await expect(page.getByRole('heading', { name: 'Spring party' })).toBeVisible();
  await expect(page.getByText('Waiting for a team to join…')).toHaveCount(2);
  await expect(page.getByText('Castle siege')).toHaveCount(2);
  await expect(page.getByText('Match 1 · Teams play together')).toBeVisible();

  // The games and events page lists them, the event waiting for its teams
  await page.goto('/admin');
  await expect(page.locator('.game h3')).toHaveText(['Castle siege']);
  await expect(page.locator('.template h3')).toHaveText(['Spring party']);
  await expect(page.locator('.event', { hasText: 'Spring party' })).toContainText('Waiting for teams');
});
