/**
 * Runs a test server's command (`GAMEBOARD_E2E_SERVER`, through the shell) and keeps everything it writes in a log
 * file (`GAMEBOARD_E2E_SERVER_LOG`), so a failed run on CI still shows what the server did: the log folder is
 * uploaded with the end to end report. Its errors also go to this process's stderr, as the server's own did before.
 * Playwright stops the server by ending this process and its children.
 *
 * Started with `node e2e/support/run-server.ts` (Node runs TypeScript without a build step).
 */
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const command = process.env.GAMEBOARD_E2E_SERVER!;
const log = process.env.GAMEBOARD_E2E_SERVER_LOG!;
mkdirSync(dirname(log), { recursive: true });
const file = createWriteStream(log);
file.write(`> ${command}\n`);
const server = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.pipe(file, { end: false });
server.stderr.on('data', (chunk: Buffer) => {
  file.write(chunk);
  process.stderr.write(chunk);
});
server.on('exit', (code, signal) => {
  file.end(`\n[the server exited: ${signal ?? `code ${code}`}]\n`);
  process.exitCode = code ?? 1;
});
