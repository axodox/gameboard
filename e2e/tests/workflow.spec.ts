import { Browser, expect, Locator, Page, test, TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { adminPin, adminToken, api, ok, testPhoto } from '../support/server';
import { enterPin, newPhone, openSheet, phoneSizes, slideForm, slideSheet, tapUntil } from '../support/phone';
import { expectNoScrolling, screenSizes, skipMinute } from '../support/screen';

/**
 * A whole event as it happens on the day, every device in a browser context of its own: the organizer's laptop
 * (admin pages), the big screen at 16:9, 21:9 and 4:3 at once, two team phones (one in Hungarian, on a small phone)
 * and the referee phone. Only the games and the template are made through the API (the admin pages have their own
 * tests); everything else is tapped, typed and slid on the pages.
 *
 * Teams: "Rockets" (orange, PIN 135790: Zoé with a photo, Ádám, Bori) and "Villámok" (blue, PIN 246802: Gergő,
 * Hanna). Agenda: Match 1 hot seat with spies (10 s rounds, 5 minutes like every match), a 2 minute break, Match 2
 * free play, Match 3 hot seat (abandoned, and replayed as Match 4) and a closing break, which starts when Match 3 is
 * abandoned with no match after it (the referee may finish the event from it). Screenshots of every step are kept with the test
 * results (`e2e/test-results/workflow-*`), to look at.
 */

const orangePin = '135790';
const bluePin = '246802';
const refereePin = '424242';

/** A big screen of the event: its page and size. */
interface BigScreen {
  page: Page;
  width: number;
  height: number;
}

/** The games and the template of the event, made the way the game and template editors save them. */
async function createTemplate(baseURL: string, name: string): Promise<void> {
  const client = await api(baseURL);
  const headers = { Authorization: `Bearer ${await adminToken(client)}` };
  const rules = () => [
    { id: randomUUID(), name: 'Reach the summit', type: 'objective', points: 200, firstTeamBonus: 100 },
    { id: randomUUID(), name: 'Coins', type: 'positive', points: 10, isPerMember: true },
    { id: randomUUID(), name: 'Fell off', type: 'negative', points: -20, limit: 2 },
  ];
  const race = {
    id: randomUUID(),
    name: 'Summit race',
    description: 'Race to the top, one player at a time.',
    icon: 'mountain',
    matchLength: '00:05:00',
    hotSeatInterval: '00:00:10',
    spySwapInterval: '00:01:00',
    rules: rules(),
  };
  const free = {
    ...race,
    id: randomUUID(),
    name: 'Free for all',
    description: 'Everyone plays at once.',
    icon: 'flag',
    hotSeatInterval: '00:00:00',
    spySwapInterval: '00:00:00',
    rules: rules(),
  };
  for (const game of [race, free]) await ok(client.put(`/api/admin/games/${game.id}`, { data: game, headers }));
  const id = randomUUID();
  await ok(
    client.put(`/api/admin/templates/${id}`, {
      headers,
      data: {
        id,
        name,
        description: 'Three games, then the awards.',
        plannedStartTime: '17:30:00',
        maxTeams: 2,
        agenda: [
          { id: randomUUID(), game: race },
          { id: randomUUID(), breakDuration: '00:02:00' },
          { id: randomUUID(), game: free },
          { id: randomUUID(), game: race },
          { id: randomUUID(), breakDuration: '00:02:00' },
        ],
      },
    }),
  );
  await client.dispose();
}

/** The big screens, each in a browser context of its own, at the event's sizes. */
async function openScreens(browser: Browser, url: string): Promise<BigScreen[]> {
  const screens: BigScreen[] = [];
  for (const { width, height } of screenSizes) {
    const context = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto(url);
    screens.push({ page, width, height });
  }
  return screens;
}

/**
 * Every big screen shows `text` (and `more`), fills the screen without scrolling, and keeps a screenshot with the
 * test's results (`<step>-<width>x<height>.png`).
 */
async function expectScreens(
  screens: BigScreen[],
  info: TestInfo,
  step: string,
  text: string | RegExp,
  ...more: (string | RegExp)[]
): Promise<void> {
  for (const { page, width, height } of screens) {
    for (const expected of [text, ...more]) {
      await expect(page.locator('app-hud-stage').getByText(expected).first()).toBeVisible();
    }
    await expectNoScrolling(page, width, height);
    await page.screenshot({ path: info.outputPath(`${step}-${width}x${height}.png`) });
  }
}

/** Keeps a screenshot of a phone with the test's results. */
async function shootPhone(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: info.outputPath(`${name}.png`) });
}

/**
 * Moves every screen's clock a minute ahead, until they all show `next` (see `skipMinute`): a view the server pushes
 * while the later screens are moved sets the earlier ones back to the server's time, so they are moved again.
 */
async function skipScreensMinute(screens: BigScreen[], next: string | RegExp): Promise<void> {
  const shows = (page: Page) => page.locator('app-hud-stage').getByText(next).first();
  await expect(async () => {
    for (const { page } of screens) if (!(await shows(page).isVisible())) await skipMinute(page, shows(page));
    for (const { page } of screens) await expect(shows(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** A team phone's action row ("Coins", …). */
const actionRow = (page: Page, rule: string): Locator =>
  page.locator('.rule:not(.objective)').filter({ hasText: rule });

/** A team phone's objective row. */
const objective = (page: Page, rule: string): Locator => page.locator('.objective').filter({ hasText: rule });

test('a whole event: teams join, matches with claims, a tie with overtime, an abandoned match and its replay, the results', async ({
  browser,
  baseURL,
}, info) => {
  test.setTimeout(6 * 60_000);
  const eventName = `Office cup ${randomUUID().slice(0, 6)}`;
  await createTemplate(baseURL!, eventName);

  // The organizer's laptop: unlocks editing and starts the event from its template
  const laptop = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true })).newPage();
  let eventUrl = '';
  await test.step('the organizer starts the event', async () => {
    await laptop.goto('/admin');
    await laptop.getByRole('button', { name: 'Unlock editing' }).click();
    await laptop.getByRole('dialog').getByLabel('Admin PIN').fill(adminPin);
    await laptop.getByRole('dialog').getByRole('button', { name: 'Unlock', exact: true }).click();
    await laptop.locator('.template', { hasText: eventName }).getByRole('button', { name: 'Start event' }).click();
    await laptop.getByRole('dialog').getByRole('button', { name: 'Start event' }).click();
    const welcome = laptop.getByRole('status').getByRole('link', { name: 'Open welcome screen' });
    await expect(welcome).toBeVisible();
    eventUrl = (await welcome.getAttribute('href'))!;
    expect(eventUrl).toMatch(/^\/screen\/[0-9a-f-]{36}$/);
  });
  const eventId = eventUrl.split('/').pop()!;

  const screens = await openScreens(browser, eventUrl);
  await expectScreens(screens, info, '01-welcome', eventName, 'Waiting for a team to join…');
  // The organizer taps each screen once, so the browser lets it play the hot seat gong
  for (const { page } of screens) await page.mouse.click(5, 5);

  // The phones open the links of the QR codes: the machine's address on the network (localhost without one)
  const welcome = screens[0].page;
  const teamLink = (await welcome.getByRole('img', { name: 'QR code of the team page' }).getAttribute('data-link'))!;
  const refereeLink = (await welcome.getByRole('img', { name: 'QR code of the referee page' }).getAttribute('data-link'))!;
  const site = teamLink.replace(`/team/${eventId}`, '');
  expect(site).toMatch(/^https:\/\/[^/]+:7190$/);
  expect(refereeLink).toBe(`${site}/referee/${eventId}`);
  await expect(welcome.locator('.join .address')).toHaveText(`${site.replace('https://', '')}/team/…`);

  const orange = await newPhone(browser, phoneSizes.large);
  const blue = await newPhone(browser, phoneSizes.small);
  const referee = await newPhone(browser, phoneSizes.large);

  await test.step('two phones create their teams (one in Hungarian), with a photo', async () => {
    await orange.goto(teamLink);
    await expect(orange.getByRole('heading', { name: 'Which team are you?' })).toBeVisible();
    await orange.getByRole('link', { name: 'Create a new team' }).tap();
    await orange.getByLabel('Team name').fill('Rockets');
    await orange.getByRole('button', { name: 'Orange', exact: true }).tap();
    await orange.getByLabel('Team PIN').fill(orangePin);
    await orange.getByRole('button', { name: 'Add member' }).tap();
    await orange.locator('input[type=file]:not([capture])').setInputFiles({
      name: 'zoe.png',
      mimeType: 'image/png',
      buffer: await testPhoto(orange),
    });
    await expect(orange.locator('app-photo-crop img')).toBeVisible();
    await orange.getByRole('checkbox').check();
    await orange.getByLabel('Name', { exact: true }).fill('Zoé');
    await orange.getByRole('button', { name: 'Add to team' }).tap();
    for (const name of ['Ádám', 'Bori']) {
      await orange.getByRole('button', { name: 'Add member' }).tap();
      await orange.getByLabel('Name', { exact: true }).fill(name);
      await orange.getByRole('button', { name: 'Add to team' }).tap();
    }
    await expect(orange.locator('app-member-list .name')).toHaveText(['Zoé', 'Ádám', 'Bori']);
    await slideForm(orange);
    await expect(orange.getByText('Team created · it is on the scoreboard now')).toBeVisible();
    await orange.getByRole('button', { name: 'Continue to the team controller' }).click();
    await expect(orange.getByText('Waiting for approval')).toBeVisible();

    // The second phone switches to Hungarian first; Orange is taken
    await blue.goto(teamLink);
    await blue.getByRole('button', { name: 'HU', exact: true }).tap();
    await expect(blue.getByRole('heading', { name: 'Melyik csapatban vagy?' })).toBeVisible();
    await expect(blue.locator('.team .name')).toHaveText(['Rockets']);
    await blue.getByRole('link', { name: 'Új csapat létrehozása' }).tap();
    await blue.getByLabel('Csapatnév').fill('Villámok');
    await expect(blue.getByRole('button', { name: 'Narancs (foglalt)' })).toBeDisabled();
    await blue.getByRole('button', { name: 'Kék', exact: true }).tap();
    await blue.getByLabel('Csapat PIN').fill(bluePin);
    for (const name of ['Gergő', 'Hanna']) {
      await blue.getByRole('button', { name: 'Tag hozzáadása' }).tap();
      await blue.getByLabel('Név', { exact: true }).fill(name);
      await blue.getByRole('button', { name: 'Hozzáadás a csapathoz' }).tap();
    }
    await slideForm(blue);
    await expect(blue.getByText('A csapat létrejött · már az eredményjelzőn van')).toBeVisible();
    await blue.getByRole('button', { name: 'Tovább a csapatvezérlőhöz' }).click();
    await expect(blue.getByText('Jóváhagyásra vár')).toBeVisible();
    await shootPhone(blue, info, '02-blue-waiting-hu');
  });

  // The teams are on the big screens at once, Zoé with her photo
  await expectScreens(screens, info, '02-teams', 'Rockets', 'Villámok', 'Zoé', 'Hanna', 'Match 1 · Hot seat · spies');
  for (const { page } of screens) await expect(page.locator('app-hud-stage img')).toHaveCount(1);

  await test.step('the referee sets the PIN, approves the teams and starts Match 1', async () => {
    await referee.goto(refereeLink);
    await expect(referee.getByRole('heading', { name: 'Set the referee PIN' })).toBeVisible();
    for (const step of ['Next', 'Set PIN']) {
      await enterPin(referee, refereePin);
      await referee.getByRole('button', { name: step }).tap();
    }
    await referee.getByRole('button', { name: 'Continue to referee controls' }).tap();
    await expect(referee.getByText('0 of 2 approved')).toBeVisible();
    await expect(referee.getByText('3 members · Zoé, Ádám, Bori')).toBeVisible();
    await referee.getByRole('button', { name: 'Approve Rockets' }).tap();
    await referee.getByRole('button', { name: 'Approve Villámok' }).tap();
    await expect(referee.getByText('2 of 2 approved')).toBeVisible();
    await expect(orange.getByText('Approved by the referee')).toBeVisible();
    await expect(blue.getByText('A játékvezető jóváhagyta')).toBeVisible();
    await openSheet(referee, 'Start now');
    await slideSheet(referee, 'Slide to start Match 1');
    await expect(referee.getByText('Time remaining')).toBeVisible();
  });

  await expectScreens(screens, info, '03-match1', 'Summit race', 'Match time remaining', 'Hot seat order');
  const firstPlayer = orange.locator('.who .name');
  await expect(firstPlayer).toHaveText('Zoé');
  await expect(blue.locator('.who .name')).toHaveText('Gergő');
  await expect(blue.getByText('1. kör')).toBeVisible();

  await test.step('claims: the first team bonus moves on when the first report is rejected', async () => {
    // Villámok reports first, then its phone loses the Wi-Fi
    await objective(blue, 'Reach the summit').getByRole('button', { name: 'Jelentem' }).tap();
    await expect(objective(blue, 'Reach the summit')).toContainText('Jelentve · a játékvezetőre vár');
    await blue.context().setOffline(true);
    await expect(blue.getByRole('alertdialog')).toContainText('Újracsatlakozás…');
    await objective(orange, 'Reach the summit').getByRole('button', { name: 'Report reached' }).tap();
    await expect(objective(orange, 'Reach the summit')).toContainText('Reported · waiting for the referee');

    await expect(referee.getByText('Needs your decision · 1 of 2')).toBeVisible();
    await expect(referee.getByText('Villámok reports: Reach the summit')).toBeVisible();
    await expect(referee.getByText(/The first team to reach it gets \+100\./)).toBeVisible();
    await slideSheet(referee, 'Slide to reject', -400);
    await expect(referee.locator('.last')).toContainText('Rejected · Villámok · Reach the summit');
    // Undone, then rejected again
    await tapUntil(referee.getByRole('button', { name: 'Undo' }), referee.getByText('Villámok reports: Reach the summit'));
    await slideSheet(referee, 'Slide to reject', -400);
    await expect(referee.getByText('Rockets reports: Reach the summit')).toBeVisible();
    await expect(referee.getByText(/The first team to reach it gets \+100\./)).toBeVisible();
    await slideSheet(referee, 'Slide to approve');
    await expect(objective(orange, 'Reach the summit')).toContainText('Approved · first');

    // Back online, the phone catches up with the rejection, and reports again once it reached the summit
    await blue.context().setOffline(false);
    await expect(blue.getByRole('alertdialog')).toBeHidden();
    await expect(objective(blue, 'Reach the summit')).toContainText('A játékvezető elutasította');
    await objective(blue, 'Reach the summit').getByRole('button', { name: 'Jelentem' }).tap();
    await expect(referee.getByText('Villámok reports: Reach the summit')).toBeVisible();
    await expect(referee.getByText(/Rockets already got the first team bonus\./)).toBeVisible();
    await slideSheet(referee, 'Slide to approve');
    await expect(objective(blue, 'Reach the summit')).toContainText('Jóváhagyva');
    await expect(objective(blue, 'Reach the summit')).not.toContainText('Jóváhagyva · első');
  });

  await test.step('actions, hot seat rounds and a break queued to the end of the round', async () => {
    const coins = actionRow(orange, 'Coins').getByRole('button', { name: 'Add one Coins' });
    for (let i = 0; i < 3; i++) await coins.tap();
    await expect(actionRow(orange, 'Coins').locator('.count')).toHaveText('3');
    await actionRow(blue, 'Coins').getByRole('button', { name: 'Egy hozzáadása: Coins' }).tap();
    await expect(actionRow(blue, 'Coins').locator('.count')).toHaveText('1');
    // The rounds go on: someone else plays
    await expect(firstPlayer).not.toHaveText('Zoé', { timeout: 15_000 });
    await expectScreens(screens, info, '04-claims', 'Reach the summit · first team', /^Hot seat · round [2-9]/);
    for (const { page } of screens) {
      await expect(page.getByRole('region', { name: 'Rockets' }).locator('.score .match')).toHaveText('330');
      await expect(page.getByRole('region', { name: 'Villámok' }).locator('.score .match')).toHaveText('210');
    }

    await openSheet(referee, 'Start break');
    await slideSheet(referee, 'Slide to start the break');
    await expect(referee.getByText(/The break starts when the current hot seat round ends/)).toBeVisible();
    await expect(orange.getByText('A break starts at the end of this hot seat round.')).toBeVisible();
    // At most a round later
    await expect(referee.getByRole('button', { name: 'End break now' })).toBeVisible({ timeout: 15_000 });
    await expect(orange.getByText('Break in the match')).toBeVisible();
    await expect(blue.getByText('Szünet a meccsben')).toBeVisible();
    await expect(actionRow(orange, 'Coins').getByRole('button', { name: 'Add one Coins' })).toBeDisabled();
    await expectScreens(screens, info, '05-paused', 'Resuming', /paused by the referee/);
    await shootPhone(orange, info, '05-orange-paused');
    await openSheet(referee, 'End break now');
    await slideSheet(referee, 'Slide to end the break');
    await expect(referee.getByText('Time remaining')).toBeVisible();
    await expect(orange.getByText('Break in the match')).toBeHidden();
  });

  await test.step('the referee ends Match 1 and certifies it with a correction', async () => {
    await openSheet(referee, 'End match');
    await slideSheet(referee, 'Slide to end the match');
    await expect(referee.getByRole('heading', { name: 'Certify results' })).toBeVisible();
    await expect(orange.locator('.hero .title')).toHaveText('Waiting for the referee to certify');
    await expectScreens(screens, info, '06-ended', 'Waiting for the referee to certify');
    // One of the coins was a mistake
    await expect(async () => {
      if (!(await referee.locator('.change').isVisible()))
        await referee.getByRole('button', { name: 'One less Coins' }).tap({ timeout: 1000 });
      await expect(referee.locator('.change')).toHaveText('−1', { timeout: 1000 });
    }).toPass();
    await expect(referee.locator('.result-text')).toHaveText('Rockets wins');
    await slideSheet(referee, 'Slide to certify both teams');
    await expect(referee.getByText('Certified · Rockets wins')).toBeVisible();
  });

  await expectScreens(screens, info, '07-match1-result', 'Rockets wins the match!', 'Certified by the referee');
  for (const { page } of screens) {
    await expect(page.locator('.scores .score')).toHaveText(['320', '210']);
  }
  await expect(orange.locator('.hero .label')).toHaveText('Break');
  await expect(blue.locator('.hero .label')).toHaveText('Szünet');

  await test.step('in the break another phone signs in to Rockets, and the first one signs in again', async () => {
    const second = await newPhone(browser);
    await second.goto(teamLink);
    await second.getByRole('link', { name: /Rockets/ }).tap();
    await enterPin(second, orangePin);
    await second.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await expect(second.getByText('Signed in', { exact: true })).toBeVisible();
    const popup = orange.getByRole('alertdialog');
    await expect(popup).toContainText('Signed in on another phone');
    await popup.getByRole('button', { name: 'Sign in again' }).tap();
    await enterPin(orange, orangePin);
    await orange.getByRole('button', { name: 'Sign in', exact: true }).tap();
    await orange.getByRole('button', { name: 'Continue to the team controller' }).tap();
    await expect(orange.locator('.hero .label')).toHaveText('Break');
    await expect(second.getByRole('alertdialog')).toContainText('Signed in on another phone');
    await second.context().close();
  });

  await test.step('Match 2 is set to start at the end of the break, which the referee shortens', async () => {
    await tapUntil(
      referee.getByRole('button', { name: 'Back to event control' }),
      referee.getByText('Break · time left'),
    );
    await openSheet(referee, /^Start at /);
    await slideSheet(referee, 'Slide to schedule Match 2');
    await expect(referee.getByText(/^Starts automatically at/)).toBeVisible();
    // The referee phone loses the Wi-Fi for a moment: the schedule is the server's, nothing is lost
    await referee.context().setOffline(true);
    await expect(referee.getByRole('alertdialog')).toContainText('Reconnecting…');
    await referee.context().setOffline(false);
    await expect(referee.getByRole('alertdialog')).toBeHidden();
    await expect(referee.getByText(/^Starts automatically at/)).toBeVisible();
    await skipScreensMinute(screens, /^Match 2 starts automatically at/);
    await expectScreens(screens, info, '08-break', 'Break', /^Match 2 starts automatically at/);
    for (let i = 0; i < 2; i++) {
      await openSheet(referee, '−1 min');
      await slideSheet(referee, 'Slide to remove 1 min');
    }
    await expect(referee.getByText('Time remaining')).toBeVisible();
  });

  await expectScreens(screens, info, '09-match2', 'Free for all', 'Members');
  await test.step('free play: who scored, a tie at time up, overtime', async () => {
    await actionRow(orange, 'Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await orange.getByRole('dialog', { name: 'Who scored?' }).getByRole('button', { name: /Ádám/ }).tap();
    await expect(orange.getByText('Last: Coins → Ádám')).toBeVisible();
    await actionRow(blue, 'Coins').getByRole('button', { name: 'Egy hozzáadása: Coins' }).tap();
    await blue.getByRole('dialog', { name: 'Ki szerezte?' }).getByRole('button', { name: /Gergő/ }).tap();
    await expect(blue.getByText('Utolsó: Coins → Gergő')).toBeVisible();
    for (const { page } of screens) {
      await expect(page.locator('.panel .score .match')).toHaveText(['10', '10']);
    }

    // The referee takes the time off: the scores are level
    await openSheet(referee, '−5 min');
    await slideSheet(referee, 'Slide to remove 5 min');
    await expect(referee.getByText('Time is up · it’s a tie')).toBeVisible();
    await expect(orange.getByText('Time is up · it’s a tie')).toBeVisible();
    await expect(blue.getByText('Lejárt az idő · döntetlen')).toBeVisible();
    await shootPhone(blue, info, '10-blue-tie-hu');
    await expectScreens(screens, info, '10-tie', 'Time is up · it’s a tie');

    await openSheet(referee, '+2 min overtime');
    await slideSheet(referee, 'Slide to start overtime');
    await expect(referee.getByText('Overtime remaining')).toBeVisible();
    await expect(orange.locator('.clock-label')).toHaveText('Match 2 · overtime');
    await expectScreens(screens, info, '11-overtime', 'Overtime');
    await actionRow(orange, 'Coins').getByRole('button', { name: 'Add one Coins' }).tap();
    await orange.getByRole('dialog', { name: 'Who scored?' }).getByRole('button', { name: /Zoé/ }).tap();
    for (const { page } of screens) {
      await expect(page.locator('.panel .score .match')).toHaveText(['20', '10']);
    }
    // Time is up again, Rockets ahead: the match ends on its own
    await openSheet(referee, '−5 min');
    await slideSheet(referee, 'Slide to remove 5 min');
    await expect(referee.getByRole('heading', { name: 'Match 2 ended' })).toBeVisible();
    await tapUntil(
      referee.getByRole('link', { name: 'Certify results' }),
      referee.getByRole('heading', { name: 'Certify results' }),
    );
    await slideSheet(referee, 'Slide to certify both teams');
    await expect(referee.getByText('Certified · Rockets wins')).toBeVisible();
  });

  await expectScreens(screens, info, '12-match2-result', 'Rockets wins the match!');
  await test.step('no break before Match 3: Starting soon, then an abandoned match', async () => {
    await expect(orange.locator('.hero .label')).toHaveText('Starting soon');
    await expect(blue.locator('.hero .label')).toHaveText('Hamarosan kezdődik');
    await skipScreensMinute(screens, 'Starting soon');
    await expectScreens(screens, info, '13-starting-soon', 'Starting soon');
    await tapUntil(
      referee.getByRole('button', { name: 'Back to event control' }),
      referee.getByRole('heading', { name: 'Starting soon' }),
    );
    await openSheet(referee, 'Start now');
    await slideSheet(referee, 'Slide to start Match 3');
    await expect(referee.getByText('Time remaining')).toBeVisible();
    await expect(orange.locator('.clock-label')).toHaveText('Match 3 · time left');

    // Ended by mistake: resumed, the teams score again
    await openSheet(referee, 'End match');
    await slideSheet(referee, 'Slide to end the match');
    await expect(referee.getByRole('heading', { name: 'Certify results' })).toBeVisible();
    await tapUntil(
      referee.getByRole('button', { name: 'Back to referee controls' }),
      referee.getByRole('heading', { name: 'Match 3 ended' }),
    );
    await expect(orange.locator('.hero .title')).toHaveText('Waiting for the referee to certify');
    await tapUntil(referee.getByRole('button', { name: 'Resume match' }), referee.getByText('Time remaining'));
    await expect(orange.locator('.clock-label')).toHaveText('Match 3 · time left');
    await expect(actionRow(orange, 'Coins').getByRole('button', { name: 'Add one Coins' })).toBeEnabled();

    // Then the game crashed: the referee ends the match and abandons it
    await openSheet(referee, 'End match');
    await slideSheet(referee, 'Slide to end the match');
    await expect(referee.getByRole('heading', { name: 'Certify results' })).toBeVisible();
    await tapUntil(
      referee.getByRole('button', { name: 'Back to referee controls' }),
      referee.getByRole('heading', { name: 'Match 3 ended' }),
    );
    await openSheet(referee, 'Abandon match…');
    await slideSheet(referee, 'Slide to abandon the match');
    // The closing break starts: no match is left, so the referee may finish the event at once, and the teams are
    // not promised another match
    await expect(referee.getByRole('heading', { name: 'Break', exact: true })).toBeVisible();
    await expect(referee.getByRole('button', { name: 'Finish event' })).toBeVisible();
    await expect(referee.getByText(/^No match is left: finish the event now/)).toBeVisible();
    await expect(orange.locator('.hero .title')).toHaveText('Enjoy the break');
    await expect(orange.locator('.hero .text')).toHaveText(/^The referee finishes the event soon/);
    await shootPhone(referee, info, '14-referee-closing-break');
    await shootPhone(orange, info, '14-orange-closing-break');
  });

  await expectScreens(screens, info, '14-abandoned', 'Match abandoned');
  await test.step('the abandoned match is replayed, and ends in a draw', async () => {
    await tapUntil(
      referee.getByRole('link', { name: 'Edit agenda' }),
      referee.getByRole('heading', { name: 'Edit agenda' }),
    );
    await openSheet(referee, 'Options for Match 3 · Summit race');
    await referee.getByRole('dialog').getByRole('button', { name: /Replay match/ }).tap();
    await expect(referee.locator('.upcoming .title')).toHaveText(['Match 4 · Summit race (replay)']);
    await slideSheet(referee, 'Slide to save changes');
    await expect(referee.getByText('Agenda saved · the big screen is updated')).toBeVisible();
    // The replay comes after the running break: the referee starts it without waiting for the break's end
    await tapUntil(referee.getByRole('button', { name: 'Done' }), referee.getByRole('heading', { name: 'Break', exact: true }));
    await expect(referee.getByRole('button', { name: 'Finish event' })).toBeHidden();
    await expect(orange.locator('.hero .title')).toHaveText('Match 4 after the break');
    await openSheet(referee, 'Start now');
    await slideSheet(referee, 'Slide to start Match 4');
    await expect(orange.locator('.clock-label')).toHaveText('Match 4 · time left');
    await expectScreens(screens, info, '15-match4', 'Summit race', 'Match 4 of 4');
    await openSheet(referee, 'End match');
    await slideSheet(referee, 'Slide to end the match');
    await expect(referee.locator('.result-text')).toHaveText('Draw');
    await slideSheet(referee, 'Slide to certify as a draw');
    await expect(referee.getByText('Certified · draw')).toBeVisible();
  });

  await expectScreens(screens, info, '16-draw', 'It’s a draw!');
  await test.step('the referee finishes the event and reveals the winner', async () => {
    await tapUntil(
      referee.getByRole('button', { name: 'Back to event control' }),
      referee.getByRole('heading', { name: 'All matches played' }),
    );
    await expect(referee.getByText('Rockets wins the event by 120')).toBeVisible();
    await openSheet(referee, 'Finish event');
    await slideSheet(referee, 'Slide to finish the event');
    await expect(orange.locator('.hero .title')).toHaveText('And the winner is…');
    await expect(blue.locator('.hero .title')).toHaveText('És a győztes…');
    await expectScreens(screens, info, '17-finished', 'And the winner is…');
    await openSheet(referee, 'Reveal the winner');
    await slideSheet(referee, 'Slide to reveal the winner');
    await expect(referee.getByRole('heading', { name: 'Winner revealed' })).toBeVisible();
  });

  await expectScreens(screens, info, '18-revealed', 'Rockets wins the event!', 'Thank you for playing!');
  await expect(orange.locator('.hero .title')).toHaveText('Rockets wins the event');
  await expect(orange.locator('.hero .result')).toHaveText('340 : 220');
  await expect(blue.locator('.hero .title')).toHaveText('A győztes: Rockets');
  await shootPhone(orange, info, '18-orange-revealed');
  await shootPhone(blue, info, '18-blue-revealed-hu');

  await test.step('the organizer opens the results from the admin page, and archives the event', async () => {
    await laptop.goto('/admin');
    const card = laptop.locator('.event', { hasText: eventName });
    await expect(card.getByRole('link', { name: 'Open results' })).toBeVisible();
    await expect(card).toContainText('Rockets won');
    await card.getByRole('button', { name: `Archive ${eventName}` }).click();
    await expect(laptop.getByRole('dialog')).toContainText('1 photo');
    await laptop.getByRole('dialog').getByRole('button', { name: 'Archive and delete photos' }).click();
    await expect(card.locator('.status')).toHaveText('Finished · archived');
    await card.getByRole('link', { name: 'Open results' }).click();
    await expect(laptop.getByText('Rockets wins the event!')).toBeVisible();
    // The photo is gone everywhere: Zoé shows her initial
    await expect(laptop.locator('app-hud-stage img')).toHaveCount(0);
    for (const { page } of screens) await expect(page.locator('app-hud-stage img')).toHaveCount(0);
  });

  for (const page of [laptop, orange, blue, referee, ...screens.map((screen) => screen.page)]) {
    await page.context().close();
  }
});
