import { defineConfig, devices } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { effectsOff } from './support/screen';

/** The port of the test server, away from the 7100 of a Gameboard running on the same machine. */
const port = 7190;
const baseURL = `https://localhost:${port}`;
/** A second server which nobody set up yet (no admin PIN), for the first run of the organizer. */
const firstRunPort = 7191;
const firstRunURL = `https://localhost:${firstRunPort}`;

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

/** Where the test servers write their logs: uploaded with the end to end report when a run on CI fails. */
const serverLogs = join(import.meta.dirname, 'server-logs');

/**
 * A test server on the data folder `data` (the port is in its settings), its output kept in `server-<port>.log` of
 * `serverLogs` (`support/run-server.ts`; its errors are also shown, as before). The second one is not built again:
 * Playwright starts the servers one after the other, so the first one built it.
 */
function server(url: string, data: string, build: boolean) {
  return {
    command: 'node e2e/support/run-server.ts',
    cwd: repository,
    url: `${url}/api/client-settings`,
    ignoreHTTPSErrors: true,
    // GAMEBOARD_E2E_REUSE=1 runs against test servers started by hand (same ports and web root)
    reuseExistingServer: !!process.env.GAMEBOARD_E2E_REUSE,
    timeout: 180_000,
    env: {
      ASPNETCORE_ENVIRONMENT: 'Production',
      // The time of each line, to match it with the steps of the tests (the options apply with the formatter named)
      Logging__Console__FormatterName: 'simple',
      Logging__Console__FormatterOptions__TimestampFormat: 'HH:mm:ss.fff ',
      GAMEBOARD_E2E_SERVER: `dotnet run --project src/Gameboard.Server --no-launch-profile ${build ? '' : '--no-build '}-- --Storage:DataFolder="${data}" --Web:Root="${webRoot}"`,
      GAMEBOARD_E2E_SERVER_LOG: join(serverLogs, `server-${new URL(url).port}.log`),
    },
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
    // The big screens without the particle effects, but in the tests of the effects (see effectsOff)
    storageState: effectsOff(baseURL, firstRunURL),
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: 'msedge' },
      testMatch: /(phone-controls|live|team|referee)\.spec/,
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
      use: { ...devices['Desktop Edge'], channel: 'msedge', baseURL: firstRunURL },
      testMatch: /first-run\.spec/,
    },
  ],
  webServer: [
    server(baseURL, process.env.GAMEBOARD_E2E_DATA!, !process.env.GAMEBOARD_E2E_NO_BUILD),
    server(firstRunURL, process.env.GAMEBOARD_E2E_FIRST_RUN_DATA!, false),
  ],
});
