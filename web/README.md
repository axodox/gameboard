# Gameboard web app

The Angular app with every screen of Gameboard: the big screen (`/screen/:event`), the team and referee phones (`/team/:event`, `/referee/:event`), the admin pages (`/admin`) and the UI kit (`/kit`). The structure is described in [architecture.md](../architecture.md).

## Development

1. Start the server: `dotnet run --project src/Gameboard.Server` in the repository root (https://localhost:7100).
2. In this folder: `npm ci` once, then `npm start`, and open http://localhost:4200. The dev server reloads on every change and passes `/api` and `/hubs` on to the server (`proxy.conf.json`).

Without the dev server, `npm run build` puts the app in `dist/gameboard/browser`, which the server serves in Development (`Web:Root` in `appsettings.Development.json`). `dotnet publish` of the server builds it and publishes it to `wwwroot`.

## Tests

- `npx ng test --watch=false --coverage`: the unit tests (Vitest, `*.spec.ts` next to the code), coverage in `coverage/gameboard/index.html`. Every line and branch is covered.
- The end to end tests are in `../e2e` (Playwright); `../test.ps1` runs everything.
