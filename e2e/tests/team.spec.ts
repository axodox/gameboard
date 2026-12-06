import { expect, Page, test } from '@playwright/test';
import {
  createEvent,
  Referee,
  resetTeamPin,
  storeTeamSession,
  testPhoto,
  touchMove,
} from '../support/server';
import { enterPin, newPhone as otherPhone, slideForm } from '../support/phone';

test.describe('team controller', () => {
  test('creates a team with members and a photo, and waits for the referee', async ({ page, baseURL }) => {
    const event = await createEvent(baseURL!, { teams: false });
    await page.goto(`/team/${event.eventId}`);
    await expect(page.getByRole('heading', { name: 'Which team are you?' })).toBeVisible();
    await expect(page.getByText('No teams yet. Create the first one below.')).toBeVisible();
    await expect(page.getByText('2 of 2 team slots left')).toBeVisible();

    await page.getByRole('link', { name: 'Create a new team' }).tap();
    await expect(page.getByRole('heading', { name: 'Create your team' })).toBeVisible();
    await expect(page.getByText('To create the team: a name, a color')).toBeVisible();
    await page.getByLabel('Team name').fill('Green Machine');
    await page.getByRole('button', { name: 'Green', exact: true }).tap();
    await page.getByLabel('Team PIN').fill('135790');

    // A member with a photo from the gallery
    await page.getByRole('button', { name: 'Add member' }).tap();
    await expect(page.getByRole('heading', { name: 'Add member' })).toBeVisible();
    await page.locator('input[type=file]:not([capture])').setInputFiles({
      name: 'me.png',
      mimeType: 'image/png',
      buffer: await testPhoto(page),
    });
    await expect(page.locator('app-photo-crop img')).toBeVisible();
    // The person in the photo agrees to show it
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await page.getByRole('checkbox').check();
    await page.getByLabel('Name', { exact: true }).fill('Zoé');
    await page.getByRole('button', { name: 'Add to team' }).tap();

    // One without
    await page.getByRole('button', { name: 'Add member' }).tap();
    await page.getByLabel('Name', { exact: true }).fill('Ádám');
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await expect(page.locator('app-member-list .name')).toHaveText(['Zoé', 'Ádám']);
    await expect(page.locator('app-member-list .note')).toHaveText(['', 'No photo']);

    // Ádám plays first
    await touchMove(page, page.getByRole('button', { name: 'Move Ádám (arrow keys)' }), 0, -70);
    await expect(page.locator('app-member-list .name')).toHaveText(['Ádám', 'Zoé']);

    await slideForm(page);
    await expect(page.getByText('Team created · it is on the scoreboard now')).toBeVisible();
    await page.getByRole('button', { name: 'Continue to the team controller' }).click();
    await expect(page.getByRole('heading', { name: 'Green Machine' })).toBeVisible();
    await expect(page.locator('.hero .title')).toHaveText('Waiting for the referee');
    await expect(page.getByText('Waiting for approval')).toBeVisible();
    await expect(page.locator('.member .member-name')).toHaveText(['Ádám', 'Zoé']);
    await expect(page.locator('.member .small')).toHaveText(['first player', 'first spy']);
    // The photo was saved on the server
    await expect(page.locator('.member app-avatar img')).toHaveAttribute('src', /photo/);

    // The team is on the list of another phone
    const other = await otherPhone(page.context().browser()!);
    await other.goto(`/team/${event.eventId}`);
    await expect(other.locator('.team .name')).toHaveText(['Green Machine']);
    await expect(other.getByText('1 of 2 team slots left')).toBeVisible();
    await other.context().close();
  });

  test('signs in with the PIN, and sets a new one after the organizer reset it', async ({ page, browser, baseURL }) => {
    const event = await createEvent(baseURL!);
    await page.goto(`/team/${event.eventId}`);
    await page.getByRole('link', { name: /Team Orange/ }).tap();
    await expect(page.getByText('Enter the team PIN')).toBeVisible();
    await enterPin(page, '123456');
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await expect(page.getByText('Wrong PIN · 4 attempts left')).toBeVisible();
    await enterPin(page, '111111');
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await expect(page.getByText('This phone controls Team Orange')).toBeVisible();

    // The organizer resets the PIN: the phone is signed out, and "Sign in again" opens the team's PIN entry
    await resetTeamPin(baseURL!, event, event.orange.teamId);
    const popup = page.getByRole('alertdialog');
    await expect(popup).toBeVisible();
    await popup.getByRole('button', { name: 'Sign in again' }).tap();
    await expect(page).toHaveURL(new RegExp(`/team/${event.eventId}/sign-in/${event.orange.teamId}$`));
    await expect(page.getByText('New PIN for')).toBeVisible();

    // Another phone sets the new PIN, entered twice
    const other = await otherPhone(browser);
    await other.goto(`/team/${event.eventId}`);
    await other.getByRole('link', { name: /Team Orange/ }).tap();
    await expect(other.getByText('New PIN for')).toBeVisible();
    await enterPin(other, '777777');
    await other.getByRole('button', { name: 'Next' }).tap();
    await expect(other.getByText('Step 2 of 2')).toBeVisible();
    await enterPin(other, '777778');
    await other.getByRole('button', { name: 'Set PIN' }).tap();
    await expect(other.getByText('The PINs did not match · choose it again')).toBeVisible();
    await enterPin(other, '777777');
    await other.getByRole('button', { name: 'Next' }).tap();
    await enterPin(other, '777777');
    await other.getByRole('button', { name: 'Set PIN' }).tap();
    await expect(other.getByText('PIN set · you are signed in')).toBeVisible();
    await other.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await expect(other.getByText('This phone controls Team Orange')).toBeVisible();

    // The first phone signs in with the new PIN (its entry switched by itself), which signs out the other one
    await expect(page.getByText('Enter the team PIN')).toBeVisible();
    await enterPin(page, '777777');
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await expect(page.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(other.getByRole('alertdialog')).toContainText('Signed in on another phone');
    await other.context().close();
  });

  test('edits the team: order before the event, switches during it, saved with a slide', async ({ page, baseURL }) => {
    const event = await createEvent(baseURL!);
    const referee = await Referee.signIn(baseURL!, event);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await page.getByRole('link', { name: 'Team' }).first().tap();
    await expect(page.getByRole('heading', { name: 'Your team' })).toBeVisible();
    await expect(page.getByLabel(/Team name/)).toBeDisabled();
    await expect(page.getByText('Drag to reorder')).toBeVisible();

    await page.getByRole('button', { name: 'Move Anna (arrow keys)' }).press('ArrowDown');
    await expect(page.locator('app-member-list .name').first()).toHaveText('Bence');
    await expect(page.locator('.unsaved')).toContainText('hot seat order changed');
    await page.getByRole('button', { name: 'Discard' }).tap();
    await expect(page.locator('.unsaved')).toBeHidden();
    await page.getByRole('button', { name: 'Move Anna (arrow keys)' }).press('ArrowDown');
    // The draft is kept on the phone: a reload (or the camera app) does not lose it
    await page.reload();
    await expect(page.locator('.unsaved')).toContainText('hot seat order changed');
    await expect(page.locator('app-member-list .name').first()).toHaveText('Bence');
    await slideForm(page);
    await expect(page.getByText('Saved · the scoreboard and hot seat are updated')).toBeVisible();
    expect((await referee.view()).teams[0].members.map((m) => m.name)).toEqual([
      'Bence',
      'Anna',
      'Csilla',
      'Dóra',
      'Ede',
    ]);

    // The match starts: the order is locked, members can be switched off
    await referee.approveAndStart(event);
    await expect(page.getByText('Match 1 · in progress')).toBeVisible();
    await expect(page.getByText('Switch off members who left', { exact: true })).toBeVisible();
    await expect(page.locator('.handle')).toHaveCount(0);
    await expect(page.locator('app-member-list .note').first()).toHaveText('Playing now');
    await page.getByRole('switch', { name: 'Csilla active' }).uncheck();
    await expect(page.locator('.unsaved')).toContainText('Csilla switched off');
    await slideForm(page);
    await expect(page.getByText('Saved · the scoreboard and hot seat are updated')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Csilla active' })).not.toBeChecked();
    expect((await referee.view()).teams[0].members.find((m) => m.name === 'Csilla')!.isActive).toBe(false);
    // Right after a slide Chromium may take a tap as the end of the gesture: a click is not
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('app-team-scoring')).toBeVisible();
    await referee.dispose();
  });

  test('drops the unsaved draft of a phone whose team another phone took over', async ({ page, browser, baseURL }) => {
    const event = await createEvent(baseURL!);
    const referee = await Referee.signIn(baseURL!, event);
    // Signed in with the PIN: signing in again later gives this phone the same token (its device id)
    await page.goto(`/team/${event.eventId}`);
    await page.getByRole('link', { name: /Team Orange/ }).tap();
    await enterPin(page, '111111');
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await page.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await page.getByRole('link', { name: 'Team' }).first().tap();
    await page.getByRole('button', { name: 'Move Anna (arrow keys)' }).press('ArrowDown');
    await expect(page.locator('.unsaved')).toContainText('hot seat order changed');

    // Another phone signs in to the team and adds a member
    const other = await otherPhone(browser);
    await other.goto(`/team/${event.eventId}`);
    await other.getByRole('link', { name: /Team Orange/ }).tap();
    await enterPin(other, '111111');
    await other.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await other.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await other.getByRole('link', { name: 'Team' }).first().tap();
    await other.getByRole('button', { name: 'Add member' }).tap();
    await other.getByLabel('Name', { exact: true }).fill('Fanni');
    await other.getByRole('button', { name: 'Add to team' }).tap();
    await slideForm(other);
    await expect(other.getByText('Saved · the scoreboard and hot seat are updated')).toBeVisible();

    // The first phone signs in again: its old draft is gone, Fanni stays
    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Signed in on another phone');
    await popup.getByRole('button', { name: 'Sign in again' }).tap();
    await expect(page.getByText('Enter the team PIN')).toBeVisible();
    await enterPin(page, '111111');
    await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await page.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await page.getByRole('link', { name: 'Team' }).first().tap();
    await expect(page.locator('app-member-list .name')).toHaveText(['Anna', 'Bence', 'Csilla', 'Dóra', 'Ede', 'Fanni']);
    await expect(page.locator('.unsaved')).toBeHidden();
    expect((await referee.view()).teams[0].members.map((m) => m.name)).toContain('Fanni');
    await other.context().close();
    await referee.dispose();
  });

  test('scores during a match: hot seat, limits, objectives, lost answers, double taps', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!, { actions: true });
    const referee = await Referee.signIn(baseURL!, event);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await expect(page.locator('.hero .title')).toHaveText('Waiting for the referee');
    await referee.approveAndStart(event);

    await expect(page.locator('.who .name')).toHaveText('Anna');
    await expect(page.locator('.clock-label')).toHaveText('Match 1 · time left');
    await expect(page.getByText('Player points go to Anna automatically.')).toBeVisible();
    const row = (name: string) => page.locator('.rule:not(.objective)').filter({ hasText: name });
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await expect(row('Coins').locator('.count')).toHaveText('1');
    await expect(page.getByText('Last: Coins → Anna')).toBeVisible();

    // A limit: a double tap at the end counts once
    const fell = row('Fell off').getByRole('button', { name: 'Add one Fell off' });
    await fell.tap();
    await fell.dblclick();
    await expect(row('Fell off').locator('.count')).toHaveText('2');
    await expect(row('Fell off')).toContainText('limit reached');
    await expect(fell).toBeDisabled();

    // An objective: a double tap reports it once
    const summit = page.locator('.objective').filter({ hasText: 'Reach the summit' });
    await summit.getByRole('button', { name: 'Report reached' }).dblclick();
    await expect(summit).toContainText('Reported · waiting for the referee');
    await expect.poll(async () => (await referee.view()).referee.claims.length).toBe(1);
    const claim = (await referee.view()).referee.claims[0];
    await referee.send('PUT', `/claims/${claim.entryId}`, { approve: true });
    await expect(summit).toContainText('Approved · first');

    const reported = async (name: string) => {
      const match = (await referee.view()).match!;
      const rule = match.game.rules.find((r) => r.name === name)!;
      return match.teams[0].rules.find((r) => r.ruleId === rule.id)!.reported;
    };
    const coins = row('Coins').getByRole('button', { name: 'Add one Coins' });

    // An answer which is lost on the way: sent again with the same request id, it counts once
    let lost = false;
    await page.route('**/scores', async (route) => {
      if (lost) return route.continue();
      lost = true;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await coins.tap();
    await expect(row('Coins').locator('.count')).toHaveText('2');
    // The phone is done with the tap once the answer of the resent request came
    const queued = () => page.evaluate((key) => localStorage.getItem(key), `gameboard.team.queue.${event.eventId}`);
    await expect.poll(queued).toBeNull();
    expect(lost).toBe(true);
    expect(await reported('Coins')).toBe(2);
    await expect(row('Coins').locator('.count')).toHaveText('2');
    await page.unroute('**/scores');

    // The server cannot be reached for a while: the tap counts on the screen, stays on the phone over a reload,
    // and reaches the server once it can
    await page.route('**/scores', (route) => route.abort('connectionrefused'));
    await coins.tap();
    await expect(row('Coins').locator('.count')).toHaveText('3');
    await page.reload();
    await expect(row('Coins').locator('.count')).toHaveText('3');
    expect(await reported('Coins')).toBe(2);
    await page.unroute('**/scores');
    await expect.poll(() => reported('Coins'), { timeout: 30_000 }).toBe(3);
    await expect(row('Fell off').locator('.count')).toHaveText('2');

    // − removes the last one
    await row('Coins').getByRole('button', { name: 'Remove one Coins' }).tap();
    await expect(row('Coins').locator('.count')).toHaveText('2');
    await expect(page.getByText('Last: one Coins removed')).toBeVisible();
    await referee.dispose();
  });

  test('forms streaks from quick taps, on the phone and the big screen, and a removal dissolves them', async ({
    page,
    browser,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!, { actions: true, streaks: true });
    const referee = await Referee.signIn(baseURL!, event);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    const screenContext = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      ignoreHTTPSErrors: true,
    });
    const screen = await screenContext.newPage();
    await screen.goto(`/screen/${event.eventId}?effects=off`);
    await referee.approveAndStart(event);

    // The phone counts coins; the streaks are counted by the server, they have no buttons
    const row = (name: string) => page.locator('.rule:not(.objective)').filter({ hasText: name });
    const count = (name: string) => row(name).locator('.count');
    await expect(row('Coin quad')).toContainText('+60 each · 4 × Coins within 10 s');
    for (const streak of ['Coin double', 'Coin quad']) {
      await expect(row(streak).locator('.auto-tag')).toHaveText('Automatic');
      await expect(row(streak).getByRole('button')).toHaveCount(0);
      await expect(count(streak)).toHaveText('0');
    }
    const panel = screen.getByRole('region', { name: 'Team Orange' });
    const screenRow = (name: string) => panel.locator('.row').filter({ hasText: name });
    const coins = row('Coins').getByRole('button', { name: 'Add one Coins' });

    // Two coins in a row: a double, for the team and for Anna, who plays
    await coins.tap();
    await coins.tap();
    await expect(count('Coin double')).toHaveText('1');
    await expect(page.locator('.score .value').first()).toHaveText('35');
    await expect(screenRow('Coin double').locator('.count')).toHaveText('×1');
    await expect(panel.locator('.match')).toHaveText('35');
    await expect(panel.locator('app-screen-member .pill').first()).toHaveText('+35');

    // Four: one quad, not two doubles
    await coins.tap();
    await coins.tap();
    await expect(count('Coin quad')).toHaveText('1');
    await expect(count('Coin double')).toHaveText('0');
    await expect(page.locator('.score .value').first()).toHaveText('100');
    await expect(screenRow('Coin quad').locator('.count')).toHaveText('×1');
    // A rule the team has not scored with has no row
    await expect(screenRow('Coin double')).toHaveCount(0);
    await expect(panel.locator('.match')).toHaveText('100');

    // The minus cancels the last coin: the quad dissolves, the first two make a double again
    await row('Coins').getByRole('button', { name: 'Remove one Coins' }).tap();
    await expect(count('Coin quad')).toHaveText('0');
    await expect(count('Coin double')).toHaveText('1');
    await expect(page.locator('.score .value').first()).toHaveText('45');
    await expect(panel.locator('.match')).toHaveText('45');
    await expect(screenRow('Coin quad')).toHaveCount(0);

    // The referee's reports count them too
    const match = (await referee.view()).match!;
    const quad = match.game.rules.find((rule) => rule.name === 'Coin quad')!;
    expect(match.teams[0].rules.find((line) => line.ruleId === quad.id)!.streakCounts).toEqual([0, 0, 0, 0]);
    await screenContext.close();
    await referee.dispose();
  });

  test('shows the rule details and keeps the phone order of the actions, also in the next match', async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!, {
      actions: true,
      streaks: true,
      moreActions: 1,
      descriptions: true,
      repeatGame: true,
    });
    const referee = await Referee.signIn(baseURL!, event);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await referee.approveAndStart(event);

    const actions = page.locator('.rule:not(.objective) .rule-name');
    // By the exact name: the streaks' conditions name Coins too
    const row = (name: string) =>
      page.locator('.rule:not(.objective)').filter({ has: page.getByText(name, { exact: true }) });
    const add = (name: string) => row(name).getByRole('button', { name: `Add one ${name}` });
    const gameOrder = ['Coins', 'Fell off', 'Action 1', 'Coin double', 'Coin quad'];
    // The streaks (no buttons) come after the actions, although the game lists them before "Action 1"
    await expect(actions).toHaveText(gameOrder);

    // Details: the descriptions under their rows, remembered on the phone
    const details = page.getByRole('button', { name: 'Details' });
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.description')).toHaveCount(0);
    await details.tap();
    await expect(details).toHaveAttribute('aria-pressed', 'true');
    await expect(row('Coins').locator('.description')).toHaveText('Gold coins only, silver ones do not count.');
    await expect(row('Fell off').locator('.description')).toHaveCount(0);
    await expect(page.locator('.objective .description')).toHaveText('The whole team stands on the summit tile.');
    await page.reload();
    await expect(details).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.description')).toHaveCount(2);

    // Most used first: once, by the counts of the match; equal counts keep the game order
    await add('Action 1').tap();
    await expect(row('Action 1').locator('.count')).toHaveText('1');
    await add('Action 1').tap();
    await expect(row('Action 1').locator('.count')).toHaveText('2');
    await add('Fell off').tap();
    await expect(row('Fell off').locator('.count')).toHaveText('1');
    const sort = page.getByRole('button', { name: 'Most used first' });
    await sort.dblclick();
    const sorted = ['Action 1', 'Fell off', 'Coins', 'Coin double', 'Coin quad'];
    await expect(actions).toHaveText(sorted);
    await expect(page.locator('.own-order')).toContainText('Your order, kept on this phone');

    // The rows never move by themselves: three coins make Coins the most used, it stays where it is
    for (let i = 1; i <= 3; i++) {
      await add('Coins').tap();
      await expect(row('Coins').locator('.count')).toHaveText(String(i));
    }
    await expect(actions).toHaveText(sorted);
    await page.reload();
    await expect(actions).toHaveText(sorted);

    // The next match of the same game keeps the order and the details
    await referee.send('POST', '/match/end', { reason: 'referee' });
    await referee.send('POST', '/match/certify', {});
    await expect(page.locator('.hero .label')).toHaveText('Break');
    await referee.send('POST', '/match/start');
    await expect(page.locator('.clock-label')).toHaveText('Match 2 · time left');
    await expect(actions).toHaveText(sorted);
    await expect(row('Coins').locator('.count')).toHaveText('0');
    await expect(page.locator('.description')).toHaveCount(2);

    // Sorting again takes the counts of now; "Game order" forgets the phone's own order
    await add('Coins').tap();
    await expect(row('Coins').locator('.count')).toHaveText('1');
    await sort.tap();
    await expect(actions).toHaveText(['Coins', 'Fell off', 'Action 1', 'Coin double', 'Coin quad']);
    await expect(page.locator('.own-order')).toBeVisible();
    await page.locator('.own-order').getByRole('button', { name: 'Game order' }).tap();
    await expect(page.locator('.own-order')).toHaveCount(0);
    await expect(actions).toHaveText(gameOrder);
    await page.reload();
    await expect(actions).toHaveText(gameOrder);
    await expect(page.locator('.own-order')).toHaveCount(0);
    await referee.dispose();
  });

  test('follows the event: report, break, free play, finish and the winner', async ({ page, baseURL }) => {
    const event = await createEvent(baseURL!, { actions: true });
    const referee = await Referee.signIn(baseURL!, event);
    await storeTeamSession(page, event.eventId, event.orange.token);
    await page.goto(`/team/${event.eventId}`);
    await referee.approveAndStart(event);
    const row = (name: string) => page.locator('.rule:not(.objective)').filter({ hasText: name });
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await expect(row('Coins').locator('.count')).toHaveText('1');
    await expect.poll(async () => (await referee.view()).match!.teams[0].total).toBe(10);

    // A tap which cannot be sent before the match ends: refused once it gets through, which every screen says
    await page.route('**/scores', (route) => route.abort('connectionrefused'));
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await expect(page.locator('.score .value').first()).toHaveText('20');

    // The match ends: the report waits for the certification
    await referee.send('POST', '/match/end', { reason: 'referee' });
    await expect(page.locator('.hero .title')).toHaveText('Waiting for the referee to certify');
    await page.unroute('**/scores');
    const refused = page.getByRole('alert').filter({ hasText: 'Not counted' });
    await expect(refused).toContainText('Not counted: scoring is locked right now.', { timeout: 15_000 });
    await expect(refused).toContainText('If something is missing, tell the referee.');
    await refused.getByRole('button', { name: 'OK' }).tap();
    await expect(refused).toBeHidden();
    await expect(page.locator('.report')).toContainText('Your report · locked');
    await expect(page.locator('.report-row').filter({ hasText: 'Coins' })).toContainText('×1');
    await expect(page.locator('.report-row').filter({ hasText: 'Reach the summit' })).toContainText('–');
    await expect(page.locator('.report-total')).toContainText('10');

    // Certified: the break counts down to Match 2
    await referee.send('POST', '/match/certify', {});
    await expect(page.locator('.hero .label')).toHaveText('Break');
    await expect(page.locator('.hero .big')).toHaveText(/^(10:00|9:\d\d)$/);
    await expect(page.locator('.next-title')).toHaveText('Match 2 · Free for all');
    await expect(page.locator('.next-mode')).toHaveText('Teams play together');
    await expect(page.locator('.standing .total')).toHaveText(['10', '0']);

    // Free play: who scored?
    await referee.send('POST', '/match/start');
    await expect(page.getByText('Teams play together', { exact: true })).toBeVisible();
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Who scored?' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: /Bence/ }).tap();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Last: Coins → Bence')).toBeVisible();
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await sheet.getByRole('button', { name: 'Team only' }).tap();
    await expect(page.getByText('Last: Coins → team')).toBeVisible();
    await row('Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await sheet.getByRole('button', { name: 'Cancel' }).tap();
    await expect(row('Coins').locator('.count')).toHaveText('2');

    await referee.send('POST', '/match/end', { reason: 'referee' });
    await referee.send('POST', '/match/certify', {});
    await expect(page.locator('.hero .label')).toHaveText('All matches played');
    await referee.send('POST', '/finish');
    await expect(page.locator('.hero .title')).toHaveText('And the winner is…');
    await expect(page.getByRole('link', { name: 'Team' })).toHaveCount(0);
    await referee.send('POST', '/reveal');
    await expect(page.locator('.hero .title')).toHaveText('Team Orange wins the event');
    await expect(page.locator('.hero .result')).toHaveText('30 : 0');
    await expect(page.locator('.hero .text')).toContainText('Congratulations! Team Orange won 2 of the 2 matches');
    await referee.dispose();
  });
});
