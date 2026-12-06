import { expect, Page, test, TestInfo } from '@playwright/test';
import { api, createEvent, Referee, renameEvent, TeamPhone } from '../support/server';

/** The big screen sizes of the event: 16:9, 21:9 and 4:3. The HUD is laid out for 1920×1080. */
const screens = [
  { width: 1920, height: 1080, scale: 1 },
  { width: 2560, height: 1080, scale: 1 },
  { width: 1600, height: 1200, scale: 1600 / 1920 },
];

/** The page fills the screen exactly: nothing scrolls, nothing sticks out. */
async function expectNoScrolling(page: Page, width: number, height: number): Promise<void> {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(size).toEqual({ width, height });
}

/** Keeps a screenshot of the screen with the test's results (to look at, not compared). */
async function shoot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: info.outputPath(`${name}.png`) });
}

/** The texts and pictures of the screen (elements with text of their own, or without children). */
async function contentBoxes(page: Page, within = 'app-hud-stage') {
  return page.locator(within).evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter(
        (element) =>
          // The effects' canvases cover the whole stage, they are not content
          element.tagName !== 'CANVAS' &&
          (element.children.length === 0 ||
            [...element.childNodes].some(
              (node) => node.nodeType === 3 && node.textContent!.trim(),
            )),
      )
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0)
      .map(({ element, box }) => ({
        what: `${element.tagName.toLowerCase()}.${[...element.classList].join('.')} ${element.textContent!.trim().slice(0, 30)}`,
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
      })),
  );
}

/** "Tap to enable sound" is on the screen, without covering any of its content. */
async function expectSoundButtonClear(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Tap to enable sound' });
  await expect(button).toBeVisible();
  const box = (await button.boundingBox())!;
  const covered = (await contentBoxes(page))
    .filter(
      (other) =>
        !other.what.startsWith('button.sound-button') &&
        other.left < box.x + box.width &&
        other.right > box.x &&
        other.top < box.y + box.height &&
        other.bottom > box.y,
    )
    // The button's own icon and text
    .filter((other) => other.left < box.x || other.right > box.x + box.width);
  expect(covered).toEqual([]);
}

/**
 * Moves the page's clock a minute and a second past the server's time of the last view, so the result of a
 * certified match gives way to the break (the timers keep running, the connection stays).
 */
async function skipMinute(page: Page): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 61_000);
}

for (const { width, height, scale } of screens) {
  test.describe(`big screen at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test('the HUD scales to the screen, fills it and never scrolls', async ({ page, baseURL }) => {
      const event = await createEvent(baseURL!);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
      await expect(page.getByText('Team Orange')).toBeVisible();
      const footer = page.getByText('Waiting for the referee to start Match 1');
      await expect(footer).toBeVisible();

      const fontSize = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
      expect(fontSize).toBeCloseTo(16 * scale, 1);
      const stage = (await page.locator('app-hud-stage').boundingBox())!;
      expect(stage).toEqual({ x: 0, y: 0, width, height });
      // The title is 4.5rem: 72 px on the reference screen
      const title = (await page
        .getByRole('heading', { name: 'Friday team building' })
        .boundingBox())!;
      expect(title.height).toBeCloseTo(72 * scale, -1);
      await expectNoScrolling(page, width, height);
      // The footer stays on the screen
      const box = (await footer.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    });

    test('the event start shows the QR codes, the teams and the agenda', async ({
      page,
      baseURL,
    }, info) => {
      const event = await createEvent(baseURL!);
      await page.goto(`/screen/${event.eventId}`);
      // The codes point at the laptop's address on the network (or this one's, when the test runs on its own)
      await expect(page.getByRole('img', { name: 'QR code of the team page' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'QR code of the referee page' })).toBeVisible();
      await expect(page.getByText(/^\S+:7190\/team\/…$/)).toBeVisible();
      await expect(page.getByText(/^\S+:7190\/referee\/…$/)).toBeVisible();
      const client = await api(baseURL!);
      const site = (await (await client.get('/api/site-address')).json()) as { url: string };
      await client.dispose();
      expect(site.url).toMatch(/^https:\/\/[^/]+:7190$/);

      await expect(page.getByText('5 members')).toBeVisible();
      await expect(page.getByText('4 members')).toBeVisible();
      for (const name of ['Anna', 'Ede', 'Gergő', 'Júlia']) {
        await expect(page.getByText(name, { exact: true })).toBeVisible();
      }
      await expect(page.getByText('Match 1 · Hot seat · spies')).toBeVisible();
      await expect(page.getByText('Match 2 · Free play')).toBeVisible();
      await expect(page.getByText(/approx\.$/)).toBeVisible();
      // The QR code is square and large enough to scan from the room
      const code = (await page
        .getByRole('img', { name: 'QR code of the team page' })
        .boundingBox())!;
      expect(code.width).toBeCloseTo(code.height, 0);
      expect(code.width).toBeGreaterThan(250 * scale);
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'event-start');
    });

    test('the screen follows a match from the scoreboard to the final results', async ({
      page,
      baseURL,
    }, info) => {
      test.setTimeout(120_000);
      const event = await createEvent(baseURL!, { actions: true });
      const referee = await Referee.signIn(baseURL!, event);
      // Like a browser opened on the laptop (the test browser may allow sound at once): sound needs a tap first
      await page.addInitScript(() => {
        const Real = window.AudioContext;
        window.AudioContext = class extends Real {
          constructor(options?: AudioContextOptions) {
            super(options);
            void this.suspend();
          }
        };
      });
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByText('Waiting for the referee to start Match 1')).toBeVisible();
      // A hot seat match is ahead: the browser has not allowed the sound yet
      await expect(page.getByRole('button', { name: 'Tap to enable sound' })).toBeVisible();

      await referee.approveAndStart(event);
      await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();
      const prompt = page.getByRole('dialog', { name: 'Tap to enable sound' });
      await expect(prompt).toBeVisible();
      await shoot(page, info, 'sound');
      await prompt.getByRole('button').click();
      await expect(prompt).toBeHidden();
      await expect(page.getByRole('button', { name: 'Tap to enable sound' })).toBeHidden();

      // The teams report: the scoreboard follows
      const client = await api(baseURL!);
      const view = await referee.view();
      const match = view.match!;
      const rule = (name: string) => match.game.rules.find((r) => r.name === name)!.id;
      const orange = new TeamPhone(client, event.eventId, event.orange);
      const blue = new TeamPhone(client, event.eventId, event.blue);
      for (let i = 0; i < 3; i++) await orange.score(match.itemId, rule('Coins'));
      await orange.claim(match.itemId, rule('Reach the summit'));
      await blue.score(match.itemId, rule('Coins'));
      await blue.score(match.itemId, rule('Fell off'));
      const claims = (await referee.view()).referee.claims;
      for (const claim of claims)
        await referee.send('PUT', `/claims/${claim.entryId}`, { approve: true });

      const orangePanel = page.getByRole('region', { name: 'Team Orange' });
      const bluePanel = page.getByRole('region', { name: 'Team Blue' });
      await expect(orangePanel.locator('.match')).toHaveText('330');
      await expect(bluePanel.locator('.match')).toHaveText('−10');
      await expect(orangePanel.getByText('Reach the summit · first team')).toBeVisible();
      await expect(orangePanel.getByText('Done')).toBeVisible();
      await expect(orangePanel.getByText('×3')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Hot seat · round 1' })).toBeVisible();
      await expect(page.getByText('Match time remaining')).toBeVisible();
      await expect(page.getByText('Up next')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'scoreboard');

      // The match ends, and the referee certifies it
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await expect(page.getByRole('heading', { name: 'Match over' })).toBeVisible();
      await expect(page.getByText('Waiting for the referee to certify')).toBeVisible();
      await referee.send('POST', '/match/certify', {});
      await expect(
        page.getByRole('heading', { name: 'Team Orange wins the match!' }),
      ).toBeVisible();
      await expect(page.getByText('Certified by the referee')).toBeVisible();
      await expect(page.getByText('Team Orange takes the overall lead by 340')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'match-end');

      // A minute later the break takes over
      await skipMinute(page);
      await expect(page.locator('.center-label')).toHaveText('Break');
      await expect(page.getByText('Match 2 of 2 next')).toBeVisible();
      await expect(page.getByText('Event standings')).toBeVisible();
      await expect(page.getByText('The referee starts Match 2 after the break')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'break');

      // The break is over: "Starting soon" until the referee starts the match
      await referee.send('POST', '/break/adjust', { seconds: -3600 });
      await expect(
        page.getByRole('heading', { name: 'Team Orange wins the match!' }),
      ).toBeVisible();
      await skipMinute(page);
      await expect(page.getByText('Starting soon')).toBeVisible();
      await expect(page.getByText('Break time is up · Match 2 of 2 next')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'starting-soon');

      // Match 2 is abandoned: it does not count
      await referee.send('POST', '/match/start');
      await expect(page.getByRole('heading', { name: 'Free for all' })).toBeVisible();
      await expect(page.getByText('Members').first()).toBeVisible();
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await referee.send('POST', '/match/abandon');
      await expect(page.getByRole('heading', { name: 'Match abandoned' })).toBeVisible();
      await expect(
        page.getByText('Match 2 does not count. The referee may replay it later.'),
      ).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'abandoned');

      // The final results: first the suspense, then the winner
      await referee.send('POST', '/finish');
      await expect(page.getByRole('heading', { name: 'And the winner is…' })).toBeVisible();
      await expect(
        page.getByText('Matches won 1 : 0 · the referee reveals the event totals'),
      ).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'results');
      await referee.send('POST', '/reveal');
      await expect(
        page.getByRole('heading', { name: 'Team Orange wins the event!' }),
      ).toBeVisible();
      await expect(page.getByText('by 340 points · matches won 1 : 0')).toBeVisible();
      await expect(page.getByText('Thank you for playing!')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'revealed');

      await client.dispose();
      await referee.dispose();
    });

    test('large teams and a long breakdown fit the scoreboard and the final results', async ({
      page,
      baseURL,
    }, info) => {
      test.setTimeout(120_000);
      // Ten rows of breakdown: the summit and its bonus, Coins, Fell off and six more
      const event = await createEvent(baseURL!, { actions: true, moreActions: 6, sizes: [10, 17] });
      const referee = await Referee.signIn(baseURL!, event);
      await referee.approveAndStart(event);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();

      for (const name of ['Team Orange', 'Team Blue']) {
        const panel = page.getByRole('region', { name });
        await expect(panel.locator('.row')).toHaveCount(10);
        // The breakdown ends above the members' heading, and every member is inside the panel
        const lastRow = (await panel.locator('.row').last().boundingBox())!;
        const heading = (await panel.locator('.crew-head').boundingBox())!;
        expect(lastRow.y + lastRow.height).toBeLessThanOrEqual(heading.y);
        const box = (await panel.boundingBox())!;
        for (const member of await panel.locator('app-screen-member').all()) {
          const avatar = (await member.boundingBox())!;
          expect(avatar.y).toBeGreaterThan(heading.y);
          expect(avatar.y + avatar.height).toBeLessThanOrEqual(box.y + box.height);
          expect(avatar.x + avatar.width).toBeLessThanOrEqual(box.x + box.width);
        }
      }
      // Blue's members keep the hot seat order from left to right, also on its mirrored side
      const blue = page.getByRole('region', { name: 'Team Blue' }).locator('app-screen-member');
      const first = (await blue.nth(0).boundingBox())!;
      const second = (await blue.nth(1).boundingBox())!;
      expect(first.x).toBeLessThan(second.x);
      await expect(blue.nth(0)).toContainText('Blue 1');
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'scoreboard-large');

      // Both matches played, the winner revealed: the rosters, the trophy and the thanks fit the screen
      for (const step of [0, 1]) {
        if (step === 1) {
          await referee.send('POST', '/break/adjust', { seconds: -3600 });
          await referee.send('POST', '/match/start');
        }
        await referee.send('POST', '/match/end', { reason: 'referee' });
        await referee.send('POST', '/match/certify', {});
      }
      await referee.send('POST', '/finish');
      await referee.send('POST', '/reveal');
      await expect(page.getByText('Thank you for playing!')).toBeVisible();
      const members = page.locator('.roster app-screen-member');
      await expect(members).toHaveCount(27);
      for (const member of await members.all()) {
        const box = (await member.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
      const thanks = (await page.locator('.thanks').boundingBox())!;
      expect(thanks.y + thanks.height).toBeLessThanOrEqual(height);
      const trophy = (await page.locator('.trophy').boundingBox())!;
      expect(trophy.height).toBeCloseTo(72 * scale, 0);
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'results-large');
      await referee.dispose();
    });

    test('"Tap to enable sound" keeps clear of the content of every screen', async ({
      page,
      baseURL,
    }, info) => {
      test.setTimeout(120_000);
      // The hot seat match is the second one: the screen asks for the sound the whole first match long
      const event = await createEvent(baseURL!, { actions: true, freePlayFirst: true });
      const referee = await Referee.signIn(baseURL!, event);
      // A browser which has not had a tap yet
      await page.addInitScript(() => {
        const Real = window.AudioContext;
        window.AudioContext = class extends Real {
          constructor(options?: AudioContextOptions) {
            super(options);
            void this.suspend();
          }
        };
      });
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByText('Waiting for the referee to start Match 1')).toBeVisible();
      await expectSoundButtonClear(page);

      // The free play scoreboard: Team Blue's last member is at the bottom right corner
      await referee.approveAndStart(event);
      await expect(page.getByRole('heading', { name: 'Free for all' })).toBeVisible();
      await expectSoundButtonClear(page);
      await shoot(page, info, 'sound-free-play');

      // Team Blue scores: its star of the match is at the bottom right corner of the match end
      const client = await api(baseURL!);
      const view = await referee.view();
      const match = view.match!;
      const coins = match.game.rules.find((r) => r.name === 'Coins')!.id;
      const last = view.teams.find((team) => team.id === event.blue.teamId)!.members.at(-1)!;
      await new TeamPhone(client, event.eventId, event.blue).score(match.itemId, coins, last.id);
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await referee.send('POST', '/match/certify', {});
      await expect(page.getByRole('heading', { name: 'Team Blue wins the match!' })).toBeVisible();
      await expect(page.locator('.stars.mirrored .pill')).toHaveText('+10');
      await expectSoundButtonClear(page);
      await shoot(page, info, 'sound-match-end');

      // The break with its agenda
      await skipMinute(page);
      await expect(page.locator('.center-label')).toHaveText('Break');
      await expectSoundButtonClear(page);
      await client.dispose();
      await referee.dispose();
    });

    test('the screen follows the event live, and shows when it lost the server', async ({
      page,
      context,
      baseURL,
    }) => {
      const event = await createEvent(baseURL!);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
      await renameEvent(baseURL!, event, 'Friday games');
      await expect(page.getByRole('heading', { name: 'Friday games' })).toBeVisible();

      await context.setOffline(true);
      const popup = page.getByRole('alertdialog');
      await expect(popup).toContainText(
        'The scoreboard lost its connection to the Gameboard server',
      );
      const panel = (await popup.locator('.panel').boundingBox())!;
      expect(panel.x).toBeGreaterThan(0);
      expect(panel.x + panel.width).toBeLessThan(width);
      expect(panel.width).toBeCloseTo(620 * scale, -1);

      await renameEvent(baseURL!, event, 'Friday finals');
      await context.setOffline(false);
      await expect(popup).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Friday finals' })).toBeVisible();
    });
  });
}
