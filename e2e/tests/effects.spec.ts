import { expect, Page, test } from '@playwright/test';
import { api, createEvent, Referee, TeamPhone } from '../support/server';

/**
 * The visual effects of the big screen in a real browser: the renderer the browser has first and its fallbacks, the
 * gradient when none works, the quality setting, and the fire on the side of the team which scores. Edge draws WebGPU,
 * WebGL 2 and the 2D canvas headless too (WebGPU on a machine with a GPU). The other tests switch the effects off
 * (`effectsOff`), these start without that.
 */
test.use({ viewport: { width: 1920, height: 1080 }, storageState: { cookies: [], origins: [] } });
// One at a time: a build machine without a GPU draws WebGL in software, two such pages at once would starve it
test.describe.configure({ mode: 'default' });

const effects = (page: Page) => page.locator('app-screen-effects');
const gradient = (page: Page) => page.locator('app-ambient-gradient');

/**
 * What draws in this browser: the WebGPU adapter (null without one) and the renderer of WebGL 2 (null without it).
 * Software renderers (SwiftShader, WARP, llvmpipe) show here, as on a build machine without a GPU.
 */
async function graphics(page: Page) {
  return page.evaluate(async () => {
    type Adapter = { info: Record<string, unknown> };
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    const gl = document.createElement('canvas').getContext('webgl2');
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    // The fields of the adapter's info are getters of its prototype
    const info = (object: Record<string, unknown>) =>
      Object.fromEntries(
        Object.keys(Object.getPrototypeOf(object)).map((key) => [key, object[key]]),
      );
    return {
      webGpu: adapter ? info(adapter.info) : null,
      webGl2: gl ? String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null,
    };
  });
}

/**
 * Whether the browser draws in software only: no WebGPU adapter, and WebGL 2 on SwiftShader, WARP or llvmpipe (a
 * build machine without a GPU, such as the GitHub runner). It draws the particles at a few frames per second there.
 */
async function drawsInSoftware(page: Page): Promise<boolean> {
  const { webGpu, webGl2 } = await graphics(page);
  return !webGpu && /SwiftShader|llvmpipe|Basic Render|WARP/i.test(webGl2 ?? '');
}

/**
 * The fire and the halos are measured in screenshots of many frames, which a software renderer cannot draw in time
 * (and drawing them starves the build machine's other tests): those tests need a GPU. The renderer, its fallbacks,
 * the gradient and the quality setting are still checked everywhere.
 */
async function needsGpu(page: Page): Promise<void> {
  test.skip(await drawsInSoftware(page), 'The browser draws in software only (no GPU)');
}

/** Makes the browser of `page` one in which no renderer of the effects works: no WebGPU, no WebGL 2, no 2D canvas. */
async function withoutRenderers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (Navigator.prototype as { gpu?: unknown }).gpu;
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: Parameters<typeof real>
    ) {
      return this.className.startsWith('effects-') ? null : real.apply(this, args);
    } as typeof real;
  });
}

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
}, info) => {
  const event = await createEvent(baseURL!);
  await page.goto(`/screen/${event.eventId}`);
  // Kept with the results (and printed), to tell what the build machine draws with
  const drawing = await graphics(page);
  console.log(`Graphics of the browser: ${JSON.stringify(drawing)}`);
  await info.attach('graphics', { body: JSON.stringify(drawing, null, 2), contentType: 'application/json' });
  await expect(effects(page)).toHaveAttribute('data-renderer', drawing.webGpu ? 'webgpu' : 'webgl2');
  await expect(gradient(page)).toHaveCount(0);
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

test('without a renderer, a gradient in the teams’ colors drifts behind the screen, still with reduced motion', async ({
  page,
  browser,
  baseURL,
}) => {
  const event = await createEvent(baseURL!);
  const messages: string[] = [];
  page.on('console', (message) => messages.push(message.text()));
  await withoutRenderers(page);
  await page.goto(`/screen/${event.eventId}`);
  await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  await expect(effects(page)).toHaveAttribute('data-renderer', 'none');
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(messages.filter((text) => text.includes('a gradient is shown instead'))).toHaveLength(1);
  // Three glows a side, in the colors of Team Orange and Team Blue, drifting
  const sides = gradient(page).locator('.side');
  await expect(sides).toHaveCount(2);
  await expect(gradient(page).locator('.glow')).toHaveCount(6);
  expect(await sides.first().evaluate((side) => side.style.getPropertyValue('--glow'))).toContain(
    'rgba(255, 138, 61',
  );
  expect(await sides.last().evaluate((side) => side.style.getPropertyValue('--glow'))).toContain(
    'rgba(61, 165, 255',
  );
  const drifting = () =>
    gradient(page)
      .locator('.glow')
      .evaluateAll((glows) =>
        glows.flatMap((glow) => glow.getAnimations()).filter((a) => a.playState === 'running').length,
      );
  expect(await drifting()).toBe(6);
  // Behind the content, which it lets every tap through to
  const stage = (await gradient(page).boundingBox())!;
  expect(stage).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  expect(await gradient(page).evaluate((element) => getComputedStyle(element).pointerEvents)).toBe('none');
  const title = page.getByRole('heading', { name: 'Friday team building' });
  const box = (await title.boundingBox())!;
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('app-ambient-gradient') ?? null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    ),
  ).toBeNull();

  // Still on a device which asks for reduced motion
  const calm = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    reducedMotion: 'reduce',
  });
  const calmPage = await calm.newPage();
  await withoutRenderers(calmPage);
  await calmPage.goto(`/screen/${event.eventId}`);
  await expect(gradient(calmPage).locator('.glow')).toHaveCount(6);
  expect(
    await gradient(calmPage)
      .locator('.glow')
      .evaluateAll((glows) => glows.flatMap((glow) => glow.getAnimations()).length),
  ).toBe(0);
  await calm.close();
});

test('keeps the quality picked with the address on the device', async ({ page, baseURL }) => {
  const event = await createEvent(baseURL!);
  await page.goto(`/screen/${event.eventId}?effects=off`);
  await expect(page.getByRole('heading', { name: 'Friday team building' })).toBeVisible();
  await expect(effects(page)).toHaveAttribute('data-renderer', 'off');
  await expect(page.locator('canvas')).toHaveCount(0);
  // The gradient stands in for the particles
  await expect(gradient(page).locator('.glow')).toHaveCount(6);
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
  await needsGpu(page);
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
    await needsGpu(page);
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
    // Nothing behind the pill either: the gradient which stands in for the effects is hidden
    await plainPage.addStyleTag({ content: 'app-ambient-gradient { display: none; }' });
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
