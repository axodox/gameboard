import { defineConfig, devices } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The port of the test server, away from the 7100 of a Gameboard running on the same machine. */
const port = 7190;
const baseURL = `https://localhost:${port}`;

const repository = resolve(import.meta.dirname, '..');
const webRoot = join(repository, 'web', 'dist', 'gameboard', 'browser');
if (!existsSync(join(webRoot, 'index.html'))) {
  throw new Error(
    `The web app is not built: run "npm run build" in web/ first (looked in ${webRoot}).`,
  );
}

// A new, empty data folder for each run. The workers load this file again: they inherit the folder of the main process.
if (!process.env.GAMEBOARD_E2E_DATA) {
  // The folders of earlier runs go first (one still locked by a running server stays)
  for (const old of readdirSync(tmpdir()).filter((name) => name.startsWith('gameboard-e2e-'))) {
    try {
      rmSync(join(tmpdir(), old), { recursive: true, force: true });
    } catch {
      // in use
    }
  }
  process.env.GAMEBOARD_E2E_DATA = mkdtempSync(join(tmpdir(), 'gameboard-e2e-'));
  writeFileSync(join(process.env.GAMEBOARD_E2E_DATA, 'settings.json'), JSON.stringify({ port }));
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
  ],
  webServer: {
    command: `dotnet run --project src/Gameboard.Server --no-launch-profile ${process.env.GAMEBOARD_E2E_NO_BUILD ? '--no-build ' : ''}-- --Storage:DataFolder="${process.env.GAMEBOARD_E2E_DATA}" --Web:Root="${webRoot}"`,
    cwd: repository,
    url: `${baseURL}/api/client-settings`,
    ignoreHTTPSErrors: true,
    // GAMEBOARD_E2E_REUSE=1 runs against a test server started by hand (same port and web root)
    reuseExistingServer: !!process.env.GAMEBOARD_E2E_REUSE,
    timeout: 180_000,
    env: { ASPNETCORE_ENVIRONMENT: 'Production' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
