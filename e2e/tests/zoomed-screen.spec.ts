import { expect, Page, test } from '@playwright/test';
import { api, createEvent, Referee, TeamPhone } from '../support/server';
import { expectNoScrolling, openZoomed, screenSizes, skipMinute } from '../support/screen';

/**
 * The texts and pictures of the stage which leave the window (elements with text of their own, or without children).
 * The rows of a list which scrolls by itself (AutoScroll) are clipped by its box, so they do not count.
 */
async function outside(page: Page): Promise<string[]> {
  return page.locator('app-hud-stage').evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter(
        (element) =>
          // The effects cover the whole stage, they are not content
          !element.closest('app-screen-effects') &&
          !element.closest('[appautoscroll]') &&
          (element.children.length === 0 ||
            [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim())),
      )
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(
        ({ box }) =>
          box.width > 0 &&
          box.height > 0 &&
          (box.left < -0.5 || box.top < -0.5 || box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5),
      )
      .map(({ element }) => `${element.tagName.toLowerCase()} ${element.textContent!.trim().slice(0, 30)}`),
  );
}

/** The page fills the window without scrolling, and nothing of it leaves the window. */
async function expectFits(page: Page): Promise<void> {
  const window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await expectNoScrolling(page, window.width, window.height);
  expect(await outside(page)).toEqual([]);
}

/** The root font size (CSS px) and the room of the stage (`--hud-width`, `--hud-height`, in rem). */
async function hud(page: Page) {
  return page.locator('app-hud-stage').evaluate((stage: HTMLElement) => ({
    fontSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
    width: parseFloat(stage.style.getPropertyValue('--hud-width')),
    height: parseFloat(stage.style.getPropertyValue('--hud-height')),
  }));
}

/** The box of `selector` on the page. */
async function box(page: Page, selector: string) {
  return (await page.locator(selector).first().boundingBox())!;
}

for (const { width, height, scale } of screenSizes) {
  test(`at 125 % every screen of a ${width}x${height} window fits, larger and with less room`, async ({
    baseURL,
  }) => {
    test.setTimeout(120_000);
    // Large teams and a game with many rules: the most the screens have to hold
    const event = await createEvent(baseURL!, { actions: true, moreActions: 15, sizes: [10, 17] });
    const referee = await Referee.signIn(baseURL!, event);
    const window = await openZoomed(baseURL!, width, height, 1.25);
    const { page } = window;
    await page.goto(`/screen/${event.eventId}`);
    await expect(page.getByText('Waiting for the referee to start Match 1')).toBeVisible();

    // The page is 1.25 times as large: 1rem is the CSS px of 100 %, the room is that of a window 1.25 times smaller
    const room = await hud(page);
    expect(room.fontSize).toBeCloseTo(16 * scale, 1);
    expect(room.width).toBeCloseTo(width / scale / 16 / 1.25, 1);
    expect(room.height).toBeCloseTo(height / scale / 16 / 1.25, 1);
    // The welcome screen: the team's code makes room for the referee's card
    await expectFits(page);
    const links = await box(page, '.links');
    const referee1 = await box(page, '.referee');
    expect(referee1.y + referee1.height).toBeLessThanOrEqual(links.y + links.height + 1);

    // The scoreboard: the title, the clock and "Up next" side by side
    await referee.approveAndStart(event);
    await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();
    await page.mouse.click(5, 5);
    const client = await api(baseURL!);
    const match = (await referee.view()).match!;
    const orange = new TeamPhone(client, event.eventId, event.orange);
    await orange.score(match.itemId, match.game.rules.find((rule) => rule.name === 'Coins')!.id);
    await expect(page.getByRole('region', { name: 'Team Orange' }).locator('.match')).toHaveText('10');
    await expectFits(page);
    const [title, clock, coming] = await Promise.all(
      ['header .title', 'header .clock', 'header .coming'].map((selector) => box(page, selector)),
    );
    expect(title.x + title.width).toBeLessThanOrEqual(clock.x);
    expect(clock.x + clock.width).toBeLessThanOrEqual(coming.x);

    // The match end
    await referee.send('POST', '/match/end', { reason: 'referee' });
    await referee.send('POST', '/match/certify', {});
    await expect(page.getByText('Team Orange · breakdown')).toBeVisible();
    await expectFits(page);

    // The break: the countdown keeps between the next match and the standings
    await skipMinute(page, page.locator('.center-label', { hasText: 'Break' }));
    await expectFits(page);
    const countdown = await page.locator('.big').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      return { left: text.left, right: text.right };
    });
    const next = await box(page, '.next');
    const standings = await box(page, '.standings');
    expect(countdown.left).toBeGreaterThanOrEqual(next.x + next.width);
    expect(countdown.right).toBeLessThanOrEqual(standings.x);

    // The final results, before and after the reveal: on a wide window a smaller hero leaves the rosters their room
    await referee.send('POST', '/break/adjust', { seconds: -3600 });
    await referee.send('POST', '/match/start');
    await referee.send('POST', '/match/end', { reason: 'referee' });
    await referee.send('POST', '/match/certify', {});
    await referee.send('POST', '/finish');
    await expect(page.getByRole('heading', { name: 'And the winner is…' })).toBeVisible();
    await expectFits(page);
    await referee.send('POST', '/reveal');
    await expect(page.getByText('Thank you for playing!')).toBeVisible();
    await expect(page.locator('.roster app-screen-member')).toHaveCount(27);
    await expectFits(page);
    await expect(page.locator('.page')).toHaveClass(width / height > 1.5 ? 'page short' : 'page');

    await window.close();
    await client.dispose();
    await referee.dispose();
  });
}

test('zooming out gives the screen more room, and beyond 125 % the room stays', async ({ baseURL }) => {
  const event = await createEvent(baseURL!);
  for (const [zoom, room, fontSize] of [
    // At 80 % the window holds 150 × 84.4 rem of 16 CSS px, shown at 12.8 px
    [0.8, { width: 150, height: 84.375 }, 16],
    [1, { width: 120, height: 67.5 }, 16],
    // At 150 % the page shows as at 125 %: the room of 125 % in a smaller rem, shown at 20 px
    [1.5, { width: 96, height: 54 }, (16 * 1.25) / 1.5],
  ] as const) {
    const window = await openZoomed(baseURL!, 1920, 1080, zoom);
    await window.page.goto(`/screen/${event.eventId}`);
    await expect(window.page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
    const shown = await hud(window.page);
    expect(shown.fontSize).toBeCloseTo(fontSize, 1);
    expect(shown.width).toBeCloseTo(room.width, 1);
    expect(shown.height).toBeCloseTo(room.height, 1);
    // The title is 4.5rem: 72 px on the screen at 100 %, as many times larger as the zoom up to 125 %
    const title = (await window.page.getByRole('heading', { name: 'Friday team building' }).boundingBox())!;
    expect(title.height * zoom).toBeCloseTo(72 * Math.min(zoom, 1.25), -1);
    await expectFits(window.page);
    await window.close();
  }
});
