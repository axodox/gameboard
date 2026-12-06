import { expect, Locator, Page, test, TestInfo } from '@playwright/test';
import { api, createEvent, Referee, renameEvent, TeamPhone } from '../support/server';
import { expectNoScrolling, screenSizes as screens, skipMinute } from '../support/screen';

/** Keeps a screenshot of the screen with the test's results (to look at, not compared). */
async function shoot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: info.outputPath(`${name}.png`) });
}

/**
 * Both teams score with every rule of the running match (the big screen lists only the rules a team scored with):
 * each action once (`extra` more times by Orange), both claims of each objective approved, Orange's first.
 */
async function scoreEveryRule(
  baseURL: string,
  event: Awaited<ReturnType<typeof createEvent>>,
  referee: Referee,
  extra: Record<string, number> = {},
): Promise<void> {
  const client = await api(baseURL);
  const match = (await referee.view()).match!;
  for (const team of [event.orange, event.blue]) {
    const phone = new TeamPhone(client, event.eventId, team);
    for (const rule of match.game.rules) {
      if (rule.type === 'objective' || rule.type === 'finish') {
        await phone.claim(match.itemId, rule.id);
        for (const claim of (await referee.view()).referee.claims)
          await referee.send('PUT', `/claims/${claim.entryId}`, { approve: true });
        continue;
      }
      const times = 1 + (team === event.orange ? (extra[rule.name] ?? 0) : 0);
      for (let i = 0; i < times; i++) await phone.score(match.itemId, rule.id);
    }
  }
  await client.dispose();
}

/** The texts and pictures of the screen (elements with text of their own, or without children). */
async function contentBoxes(page: Page, within = 'app-hud-stage') {
  return page.locator(within).evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter(
        (element) =>
          // The effects (their canvases, or the gradient standing in for them) cover the whole stage, they are not content
          !element.closest('app-screen-effects') &&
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

/** `button` is on the screen, without covering any of its content (`own` matches the button's own icon and text). */
async function expectButtonClear(page: Page, button: Locator, own: string): Promise<void> {
  await expect(button).toBeVisible();
  const box = (await button.boundingBox())!;
  const covered = (await contentBoxes(page))
    .filter(
      (other) =>
        !other.what.startsWith(own) &&
        other.left < box.x + box.width &&
        other.right > box.x &&
        other.top < box.y + box.height &&
        other.bottom > box.y,
    )
    // The button's own icon and text
    .filter((other) => other.left < box.x || other.right > box.x + box.width);
  expect(covered).toEqual([]);
}

/** "Tap to enable sound" is on the screen, without covering any of its content. */
async function expectSoundButtonClear(page: Page): Promise<void> {
  await expectButtonClear(
    page,
    page.getByRole('button', { name: 'Tap to enable sound' }),
    'button.sound-button',
  );
}

/** The join links button is in the top right corner of the screen (44 px, 8 px from the edges), covering nothing. */
async function expectJoinButtonClear(page: Page, width: number, scale: number): Promise<void> {
  const button = page.getByRole('button', { name: 'Show the join links' });
  await expectButtonClear(page, button, 'button.show');
  const box = (await button.boundingBox())!;
  expect(box.width).toBeCloseTo(44 * scale, 0);
  expect(box.height).toBeCloseTo(44 * scale, 0);
  expect(box.y).toBeCloseTo(8 * scale, 0);
  expect(box.x + box.width).toBeCloseTo(width - 8 * scale, 0);
}

/**
 * The breakdowns of the screen (`.rows`, the part which shows, its first child the track which moves), each put at
 * `at` of its scrolling (0 is the start, 1 the end of one round trip; the animation is paused there): whether it
 * scrolls, its overflow and glide (px, ms per round trip), and where the part which shows and its rows are.
 */
async function breakdownsAt(page: Page, at: number) {
  return page.locator('.rows').evaluateAll(async (all, at) => {
    // Rows which just appeared grow into their places first
    const growing = () =>
      document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'row-enter');
    await Promise.all(growing().map((a) => a.finished));
    // A size which just changed is measured by the scrolling before the next frame is drawn
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return all.map((rows) => {
      const track = rows.firstElementChild as HTMLElement;
      const [animation] = track.getAnimations();
      if (animation) {
        animation.pause();
        animation.currentTime = at * (animation.effect!.getComputedTiming().duration as number);
      }
      const box = rows.getBoundingClientRect();
      const lines = [...track.children].map((row) => row.getBoundingClientRect());
      return {
        scrolls: !!animation,
        clips: getComputedStyle(rows).overflow === 'hidden',
        overflow: track.offsetHeight - rows.clientHeight,
        rem,
        duration: animation ? (animation.effect!.getComputedTiming().duration as number) : 0,
        top: box.top,
        bottom: box.bottom,
        first: { top: lines[0].top, bottom: lines[0].bottom },
        last: { top: lines.at(-1)!.top, bottom: lines.at(-1)!.bottom },
      };
    });
  }, at);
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
      await expect(page.getByText('Match 2 · Teams play together')).toBeVisible();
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
      // Nothing scored yet: no rows
      await expect(page.locator('.panel .rows')).toHaveText(['No points yet', 'No points yet']);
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
      // Each team's rows: only the rules it scored with, the most points first
      await expect(orangePanel.locator('.row .rule')).toHaveText([
        'Reach the summit',
        'Reach the summit · first team',
        'Coins',
      ]);
      await expect(orangePanel.getByText('Done')).toBeVisible();
      await expect(orangePanel.getByText('×3')).toBeVisible();
      await expect(bluePanel.locator('.row .rule')).toHaveText(['Fell off', 'Coins']);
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
      await expect(page.getByText('Team Orange · breakdown')).toBeVisible();
      await expect(page.getByText('Certified by the referee')).toBeVisible();
      await expect(page.getByText('Team Orange takes the overall lead by 340')).toBeVisible();
      await expect(page.locator('.breakdown .rule')).toHaveText([
        'Reach the summit',
        'Reach the summit · first team',
        'Coins',
        'Fell off',
        'Coins',
      ]);
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'match-end');

      // A minute later the break takes over
      await skipMinute(page, page.locator('.center-label', { hasText: 'Break' }));
      await expect(page.locator('.center-label')).toHaveText('Break');
      await expect(page.getByText('Match 2 of 2 next')).toBeVisible();
      await expect(page.getByText('Event standings')).toBeVisible();
      await expect(page.getByText('The referee starts Match 2 after the break')).toBeVisible();
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'break');

      // The break is over: "Starting soon" until the referee starts the match
      await referee.send('POST', '/break/adjust', { seconds: -3600 });
      await expect(page.getByText('Team Orange · breakdown')).toBeVisible();
      await skipMinute(page, page.getByText('Starting soon'));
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
      // Ten rows of breakdown: the summit and its bonus, Coins, Fell off and six more (Blue has no bonus)
      const event = await createEvent(baseURL!, { actions: true, moreActions: 6, sizes: [10, 17] });
      const referee = await Referee.signIn(baseURL!, event);
      await referee.approveAndStart(event);
      await scoreEveryRule(baseURL!, event, referee);
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();

      for (const [name, rows] of [
        ['Team Orange', 10],
        ['Team Blue', 9],
      ] as const) {
        const panel = page.getByRole('region', { name });
        await expect(panel.locator('.row')).toHaveCount(rows);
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

    test('a long breakdown scrolls by itself, clear of the members', async ({
      page,
      baseURL,
    }, info) => {
      test.setTimeout(120_000);
      // 18 rules (19 rows with the first team bonus) and teams of 8: 4:3 screens have room for every row
      const scrolls = width / height > 1.5;
      const event = await createEvent(baseURL!, { actions: true, moreActions: 15, sizes: [8, 8] });
      const referee = await Referee.signIn(baseURL!, event);
      await referee.approveAndStart(event);
      await scoreEveryRule(baseURL!, event, referee, { 'Fell off': 1, 'Action 7': 2 });
      await page.goto(`/screen/${event.eventId}`);
      const panel = page.getByRole('region', { name: 'Team Orange' });
      // The rows which brought the most points first, a penalty too; equal points in the game's order
      await expect(panel.locator('.row .rule')).toHaveText([
        'Reach the summit',
        'Reach the summit · first team',
        'Fell off',
        'Action 7',
        'Coins',
        ...Array.from({ length: 15 }, (_, i) => `Action ${i + 1}`).filter((a) => a !== 'Action 7'),
      ]);

      // At the start it rests at the top, halfway down the glide it moves, then it rests with the last row shown
      const crew = (await panel.locator('.crew-head').boundingBox())!;
      const [top] = await breakdownsAt(page, 0);
      expect(top.scrolls).toBe(scrolls);
      expect(top.clips).toBe(true);
      expect(top.overflow > 0).toBe(scrolls);
      expect(top.first.top).toBeCloseTo(top.top, 0);
      expect(top.bottom).toBeLessThanOrEqual(crew.y);
      await shoot(page, info, 'breakdown-top');
      if (scrolls) {
        // 3 s at each end, and the glide there and back at 2 rem a second
        const glide = (top.overflow / top.rem / 2) * 1000;
        expect(top.duration).toBeCloseTo(2 * (3000 + glide), -2);
        const restsAtBottom = (3000 + glide + 1500) / top.duration;
        const [middle] = await breakdownsAt(page, (3000 + glide / 2) / top.duration);
        expect(middle.first.top).toBeLessThan(top.first.top - 1);
        expect(middle.first.top).toBeGreaterThan(top.first.top - top.overflow + 1);
        const [bottom] = await breakdownsAt(page, restsAtBottom);
        expect(bottom.last.bottom).toBeCloseTo(bottom.bottom, 0);
        expect(bottom.bottom).toBeLessThanOrEqual(crew.y);
        await shoot(page, info, 'breakdown-bottom');
        // And back up
        const [back] = await breakdownsAt(page, 0.999);
        expect(back.first.top).toBeCloseTo(top.top, 0);
      }
      await expectNoScrolling(page, width, height);

      // The match end scrolls its breakdowns too, above the stars of the match
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await referee.send('POST', '/match/certify', {});
      await expect(page.getByText('Team Orange · breakdown')).toBeVisible();
      const footer = (await page.locator('footer').boundingBox())!;
      for (const end of await breakdownsAt(page, 0)) {
        expect(end.clips).toBe(true);
        expect(end.scrolls).toBe(end.overflow > 0);
        expect(end.bottom).toBeLessThanOrEqual(footer.y);
      }
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'breakdown-match-end');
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
      await skipMinute(page, page.locator('.center-label', { hasText: 'Break' }));
      await expect(page.locator('.center-label')).toHaveText('Break');
      await expectSoundButtonClear(page);
      await client.dispose();
      await referee.dispose();
    });

    test('the join links button keeps clear of every screen and opens the join links', async ({
      page,
      baseURL,
    }, info) => {
      test.setTimeout(120_000);
      const event = await createEvent(baseURL!, { actions: true, freePlayFirst: true });
      const referee = await Referee.signIn(baseURL!, event);
      const client = await api(baseURL!);
      const site = ((await (await client.get('/api/site-address')).json()) as { url: string }).url;
      const button = page.getByRole('button', { name: 'Show the join links' });
      const dialog = page.getByRole('dialog', { name: 'Join links' });
      const close = dialog.getByRole('button', { name: 'Close' });

      // The welcome screen shows the QR codes itself
      await page.goto(`/screen/${event.eventId}`);
      await expect(page.getByText('Waiting for the referee to start Match 1')).toBeVisible();
      await expect(button).toHaveCount(0);

      await referee.approveAndStart(event);
      await expect(page.getByRole('heading', { name: 'Free for all' })).toBeVisible();
      await expectJoinButtonClear(page, width, scale);
      await shoot(page, info, 'join-scoreboard');

      // A click opens the links of each team's sign in and of the referee page, at the address phones reach
      await button.click();
      await expect(dialog).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await expect(close).toBeFocused();
      await expect(
        dialog.getByText(
          'Scan with a phone camera, or open the link. Each one still asks for its PIN.',
        ),
      ).toBeVisible();
      const links = [
        `${site}/team/${event.eventId}/sign-in/${event.orange.teamId}`,
        `${site}/team/${event.eventId}/sign-in/${event.blue.teamId}`,
        `${site}/referee/${event.eventId}`,
      ];
      const codes = [
        'QR code of the sign in of Team Orange',
        'QR code of the sign in of Team Blue',
        'QR code of the referee page',
      ];
      const host = site.replace('https://', '');
      await expect(dialog.getByRole('link')).toHaveText([
        `${host}/team/…`,
        `${host}/team/…`,
        `${host}/referee/…`,
      ]);
      for (const [i, link] of links.entries()) {
        await expect(dialog.getByRole('link').nth(i)).toHaveAttribute('href', link);
        await expect(dialog.getByRole('img', { name: codes[i] })).toHaveAttribute(
          'data-link',
          link,
        );
      }
      for (const hint of [
        'Opens the sign in of Team Orange.',
        'Opens the sign in of Team Blue.',
        'Opens the referee sign in.',
      ]) {
        await expect(dialog.getByText(hint)).toBeVisible();
      }
      // The whole dialog is on the screen, with codes as large as on the welcome screen
      const panel = (await dialog.boundingBox())!;
      expect(panel.x).toBeGreaterThan(0);
      expect(panel.y).toBeGreaterThan(0);
      expect(panel.x + panel.width).toBeLessThan(width);
      expect(panel.y + panel.height).toBeLessThan(height);
      const code = (await dialog.getByRole('img', { name: codes[0] }).boundingBox())!;
      expect(code.width).toBeCloseTo(252 * scale, 0);
      expect(code.height).toBeCloseTo(252 * scale, 0);
      await expectNoScrolling(page, width, height);
      await shoot(page, info, 'join-dialog');

      // ✕ closes it, and the focus goes back to the button
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute('aria-expanded', 'false');

      // The keyboard: Enter opens it, Tab goes round its controls, Escape closes it
      await page.keyboard.press('Enter');
      await expect(close).toBeFocused();
      // The dialog asks for the address each time it opens: the links follow
      await expect(dialog.getByRole('link')).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('link').nth(i)).toBeFocused();
      }
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(dialog.getByRole('link').nth(2)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();

      // A double click opens it (the second click lands on the dimmed screen, which now covers the button); a click
      // inside keeps it, a click on the dimmed screen around it closes it
      await button.dblclick();
      await expect(dialog).toBeVisible();
      await dialog.getByRole('heading', { name: 'Join links' }).click();
      await expect(dialog).toBeVisible();
      await expect(async () => {
        await page.mouse.click(10 * scale, height - 10 * scale);
        await expect(dialog).toBeHidden({ timeout: 500 });
      }).toPass();

      // In Hungarian
      await page.evaluate(() => localStorage.setItem('gameboard.language', 'hu'));
      await page.reload();
      await page.getByRole('button', { name: 'Csatlakozási linkek megjelenítése' }).click();
      const hungarian = page.getByRole('dialog', { name: 'Csatlakozási linkek' });
      await expect(hungarian.getByText('A játékvezetői bejelentkezést nyitja meg.')).toBeVisible();
      await expect(hungarian.getByRole('link')).toHaveCount(3);
      await shoot(page, info, 'join-dialog-hu');
      await page.keyboard.press('Escape');
      await page.evaluate(() => localStorage.setItem('gameboard.language', 'en'));
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Free for all' })).toBeVisible();

      // The match end: Team Blue's star of the match is at the right
      const view = await referee.view();
      const match = view.match!;
      const coins = match.game.rules.find((r) => r.name === 'Coins')!.id;
      await new TeamPhone(client, event.eventId, event.blue).score(match.itemId, coins);
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await referee.send('POST', '/match/certify', {});
      await expect(page.getByRole('heading', { name: 'Team Blue wins the match!' })).toBeVisible();
      await expectJoinButtonClear(page, width, scale);
      await shoot(page, info, 'join-match-end');

      // The break
      await skipMinute(page, page.locator('.center-label', { hasText: 'Break' }));
      await expectJoinButtonClear(page, width, scale);
      await shoot(page, info, 'join-break');

      // The hot seat scoreboard
      await referee.send('POST', '/break/adjust', { seconds: -3600 });
      await referee.send('POST', '/match/start');
      await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();
      await expectJoinButtonClear(page, width, scale);

      // The final results, before and after the reveal
      await referee.send('POST', '/match/end', { reason: 'referee' });
      await referee.send('POST', '/match/abandon');
      await referee.send('POST', '/finish');
      await expect(page.getByRole('heading', { name: 'And the winner is…' })).toBeVisible();
      await expectJoinButtonClear(page, width, scale);
      await shoot(page, info, 'join-results');
      await referee.send('POST', '/reveal');
      await expect(page.getByRole('heading', { name: 'Team Blue wins the event!' })).toBeVisible();
      await expectJoinButtonClear(page, width, scale);
      await shoot(page, info, 'join-revealed');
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
