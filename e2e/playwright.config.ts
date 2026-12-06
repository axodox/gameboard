import { defineConfig, devices } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The port of the test server, away from the 7100 of a Gameboard running on the same machine. */
const port = 7190;
const baseURL = `https://localhost:${port}`;
/** A second server which nobody set up yet (no admin PIN), for the first run of the organizer. */
const firstRunPort = 7191;

const repository = resolve(import.meta.dirname, '..');
const webRoot = join(repository, 'web', 'dist', 'gameboard', 'browser');
if (!existsSync(join(webRoot, 'index.html'))) {
  throw new Error(
    `The web app is not built: run "npm run build" in web/ first (looked in ${webRoot}).`,
  );
}

// New, empty data folders for each run. The workers load this file again: they inherit the folders of the main process.
if (!process.env.GAMEBOARD_E2E_DATA) {
  // The folders of earlier runs go first (one still locked by a running server stays)
  for (const old of readdirSync(tmpdir()).filter((name) => name.startsWith('gameboard-e2e-'))) {
    try {
      rmSync(join(tmpdir(), old), { recursive: true, force: true });
    } catch {
      // in use
    }
  }
  process.env.GAMEBOARD_E2E_DATA = dataFolder(port);
}
process.env.GAMEBOARD_E2E_FIRST_RUN_DATA ??= dataFolder(firstRunPort);

/** A new data folder whose settings put the website on `port`. */
function dataFolder(port: number): string {
  const folder = mkdtempSync(join(tmpdir(), 'gameboard-e2e-'));
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ port }));
  return folder;
}

/**
 * A test server on the data folder `data` (the port is in its settings). The second one is not built again: Playwright
 * starts the servers one after the other, so the first one built it.
 */
function server(url: string, data: string, build: boolean) {
  return {
    command: `dotnet run --project src/Gameboard.Server --no-launch-profile ${build ? '' : '--no-build '}-- --Storage:DataFolder="${data}" --Web:Root="${webRoot}"`,
    cwd: repository,
    url: `${url}/api/client-settings`,
    ignoreHTTPSErrors: true,
    // GAMEBOARD_E2E_REUSE=1 runs against test servers started by hand (same ports and web root)
    reuseExistingServer: !!process.env.GAMEBOARD_E2E_REUSE,
    timeout: 180_000,
    env: { ASPNETCORE_ENVIRONMENT: 'Production' },
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
  };
}

/**
 * End to end tests of the web app against the real server (Production settings, its own HTTPS certificate). The
 * browser is the installed Microsoft Edge, so no Playwright browser download is needed.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    channel: 'msedge',
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: 'msedge' },
      testMatch: /(kit|live|team|referee)\.spec/,
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Edge'], channel: 'msedge' },
      testMatch: /(screen|effects|routes|desktop|admin)\.spec/,
    },
    {
      // A whole event: the test opens its own contexts for the laptop, the big screens and the phones
      name: 'workflow',
      use: { ...devices['Desktop Edge'], channel: 'msedge' },
      testMatch: /workflow\.spec/,
    },
    {
      // The organizer's first visit, on the second server: it runs once per server, as it sets the admin PIN
      name: 'first-run',
      use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: `https://localhost:${firstRunPort}` },
      testMatch: /first-run\.spec/,
    },
  ],
  webServer: [
    server(baseURL, process.env.GAMEBOARD_E2E_DATA!, !process.env.GAMEBOARD_E2E_NO_BUILD),
    server(`https://localhost:${firstRunPort}`, process.env.GAMEBOARD_E2E_FIRST_RUN_DATA!, false),
  ],
});
