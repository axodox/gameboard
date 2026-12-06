import { expect, Page, test } from '@playwright/test';
import { api, createEvent, Referee, TeamPhone } from '../support/server';

/**
 * The visual effects of the big screen in a real browser: the renderer the browser has first and its fallbacks, the
 * quality setting, and the fire on the side of the team which scores. Edge draws WebGPU, WebGL 2 and the 2D canvas
 * headless too (WebGPU on a machine with a GPU).
 */
test.use({ viewport: { width: 1920, height: 1080 } });

const effects = (page: Page) => page.locator('app-screen-effects');

/** Waits until the effects say they draw live particles (the count is written every 30 frames). */
async function expectParticles(page: Page): Promise<void> {
  await expect
    .poll(async () => Number(await effects(page).getAttribute('data-particles')))
    .toBeGreaterThan(0);
}

/**
 * The share of warm (fire colored) pixels at the bottom of each third of the screen: left, middle and right. The
 * screenshot is read back in the page, so no image library is needed.
 */
async function warmth(page: Page): Promise<number[]> {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const top = Math.round(image.height * 0.7);
    const third = Math.floor(image.width / 3);
    return [0, 1, 2].map((column) => {
      const { data: pixels } = context.getImageData(column * third, top, third, image.height - top);
      let warm = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (r > 140 && r > g && g > b && r - b > 90) warm++;
      }
      return warm / (pixels.length / 4);
    });
  }, shot);
}

/**
 * How bright a part of the page is: the mean luminance (0 to 255) of a clip of a screenshot, read back in the page
 * like `warmth`.
 */
async function brightness(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<number> {
  const shot = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4)
      sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    return sum / (pixels.length / 4);
  }, shot);
}

test('draws with WebGPU when the browser has it, else WebGL 2, behind and in front of the screen', async ({
  page,
  baseURL,
}) => {
  const event = await createEvent(baseURL!);
  await page.goto(`/screen/${event.eventId}`);
  const webGpu = await page.evaluate(async () => {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(await gpu?.requestAdapter());
  });
  await expect(effects(page)).toHaveAttribute('data-renderer', webGpu ? 'webgpu' : 'webgl2');
  await expect(page.locator('canvas.effects-back')).toHaveCount(1);
  await expect(page.locator('canvas.effects-front')).toHaveCount(1);
  await expectParticles(page);
  // The canvases let every tap through to the screen
  const sound = page.getByRole('button', { name: 'Tap to enable sound' });
  if (await sound.isVisible()) {
    await sound.click();
    await expect(sound).toBeHidden();
  }
  expect(
    await page
      .locator('canvas.effects-front')
      .evaluate((canvas) => getComputedStyle(canvas).pointerEvents),
  ).toBe('none');
});

for (const renderer of ['webgl2', '2d'] as const) {
  test(`falls back to ${renderer === '2d' ? 'the 2D canvas' : 'WebGL 2'}`, async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    await page.goto(`/screen/${event.eventId}?renderer=${renderer}`);
    await expect(effects(page)).toHaveAttribute('data-renderer', renderer);
    await expect(page.locator('canvas.effects-back')).toHaveCount(1);
    // The 2D canvas draws only behind the screen
    await expect(page.locator('canvas.effects-front')).toHaveCount(renderer === '2d' ? 0 : 1);
    await expectParticles(page);
  });
}

test('keeps the quality picked with the address on the device', async ({ page, baseURL }) => {
  const event = await createEvent(baseURL!);
  await page.goto(`/screen/${event.eventId}?effects=off`);
  await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  await expect(effects(page)).toHaveAttribute('data-renderer', 'off');
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.goto(`/screen/${event.eventId}`);
  await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  await expect(effects(page)).toHaveAttribute('data-renderer', 'off');

  // Low quality draws at a lower resolution
  await page.goto(`/screen/${event.eventId}?effects=low`);
  await expect(page.locator('canvas.effects-back')).toHaveCount(1);
  await expect
    .poll(() =>
      page.locator('canvas.effects-back').evaluate((canvas: HTMLCanvasElement) => canvas.width),
    )
    .toBe(Math.round(1920 * 0.6));
  await expectParticles(page);
});

test('the fire rises on the side of the team which scores', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const event = await createEvent(baseURL!, { actions: true });
  const referee = await Referee.signIn(baseURL!, event);
  await page.goto(`/screen/${event.eventId}`);
  await referee.approveAndStart(event);
  await expect(page.getByRole('heading', { name: 'Quick race' })).toBeVisible();
  const match = (await referee.view()).match!;
  const coins = match.game.rules.find((rule) => rule.name === 'Coins')!.id;
  const client = await api(baseURL!);
  const orange = new TeamPhone(client, event.eventId, event.orange);
  // The scoreboard before any score: the sides are cold
  await page.waitForTimeout(1500);
  const [coldLeft] = await warmth(page);

  // Team Orange (on the left) scores a streak
  for (let i = 0; i < 8; i++) {
    await orange.score(match.itemId, coins);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1000);
  const [left, , right] = await warmth(page);
  await client.dispose();
  await referee.dispose();
  expect(left).toBeGreaterThan(coldLeft * 2);
  expect(left).toBeGreaterThan(0.02);
  expect(left).toBeGreaterThan(right * 2);
});

for (const renderer of ['', 'webgl2'] as const) {
  test(`keeps the score pill of a burning member dark, so the score stays readable${renderer ? ' (WebGL 2)' : ''}`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const event = await createEvent(baseURL!, { actions: true });
    const referee = await Referee.signIn(baseURL!, event);
    await page.goto(`/screen/${event.eventId}${renderer ? `?renderer=${renderer}` : ''}`);
    if (renderer) await expect(effects(page)).toHaveAttribute('data-renderer', renderer);
    // The same screen without the effects, for the pill as the screen draws it
    const plain = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
    });
    const plainPage = await plain.newPage();
    await plainPage.goto(`/screen/${event.eventId}?effects=off`);
    await referee.approveAndStart(event);
    const match = (await referee.view()).match!;
    const coins = match.game.rules.find((rule) => rule.name === 'Coins')!.id;
    const client = await api(baseURL!);
    const orange = new TeamPhone(client, event.eventId, event.orange);
    // Anna plays the hot seat: she is the best member of the match and burns at full heat
    for (let i = 0; i < 10; i++) {
      await orange.score(match.itemId, coins);
      await page.waitForTimeout(150);
    }
    const pill = (target: Page) => target.locator('app-screen-member .pill').first();
    await expect(pill(page)).toHaveText('+100');
    await expect(pill(plainPage)).toHaveText('+100');
    // Inside the pill's border and round ends
    const box = (await pill(page).boundingBox())!;
    const inset = box.height / 2;
    const clip = {
      x: box.x + inset,
      y: box.y + 3,
      width: box.width - inset * 2,
      height: box.height - 6,
    };
    // The halo pulses and flares with each score: a few frames while the scores come in
    const levels: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (i % 2 === 0) await orange.score(match.itemId, coins);
      await page.waitForTimeout(200);
      levels.push(await brightness(page, clip));
    }
    // The plain pill with the same text (each digit adds bright pixels of its own)
    await expect(pill(plainPage)).toHaveText('+150');
    const plainBox = (await pill(plainPage).boundingBox())!;
    const plainLevel = await brightness(plainPage, {
      ...clip,
      x: plainBox.x + inset,
      y: plainBox.y + 3,
    });
    await plain.close();
    await client.dispose();
    await referee.dispose();
    // The median frame: sparks drifting up across the pill brighten a frame or two (by up to about 20 when the
    // machine is busy), a halo drawn over the pill would brighten every frame (by about 20, like the ring beside it)
    const median = levels.sort((a, b) => a - b)[Math.floor(levels.length / 2)];
    expect(median).toBeLessThan(plainLevel + 10);
  });
}
