# Gameboard architecture

High level structure of the implementation. The requirements are in [design.md](design.md), the build order and status in [plan.md](plan.md).

## Overview

```
 Phones (team, referee)      Big screen / admin (browser)
          │  HTTPS + SignalR            │
          └──────────────┬──────────────┘
                         ▼
 ┌───────────────── Gameboard.Desktop (WinUI 3, MSIX) ─────────────────┐
 │ tray icon · settings window                                         │
 │   hosts ▼                                                           │
 │ ┌──────────────────── Gameboard.Server (ASP.NET Core) ────────────┐ │
 │ │ static Angular app · REST commands · SignalR hub · ticker       │ │
 │ │ sessions and PINs · event service (one lock per event)          │ │
 │ │      │ uses                                │ reads / writes     │ │
 │ │      ▼                                     ▼                    │ │
 │ │ Gameboard.Domain (pure logic)       File store (JSON + photos)  │ │
 │ └─────────────────────────────────────────────────────────────────┘ │
 └─────────────────────────────────────────────────────────────────────┘
```

Everything runs in one process on the event laptop. There is no cloud service and no database server.

## Projects

| Project | Responsibility | Depends on |
|---|---|---|
| `src/Gameboard.Domain` | Entities and all game rules: scoring, match clock, hot seat and spies, agenda, results, event phases. No I/O, no clock, no framework. | – |
| `src/Gameboard.Server` | ASP.NET Core host: file store, sessions and PINs, REST endpoints, SignalR hub, ticker, serves the web app. | Domain |
| `src/Gameboard.Desktop` | WinUI 3 tray app and settings window, starts the server in process, MSIX packaging and firewall rule. | Server |
| `web/` | Angular app with every screen: big screen, team controller, referee controller, admin pages. | Server API |
| `tests/Gameboard.Domain.Tests` | Unit tests of the domain. | Domain |
| `tests/Gameboard.Server.Tests` | Integration tests over HTTP and SignalR, with fake time and a temp data folder. | Server |
| `e2e/` | Playwright workflows: big screen, team phones and referee phone as separate browser contexts. | Running server |

## Domain (`Gameboard.Domain`)

The domain holds the rules, so they can be tested without a server.

- **Aggregates:** `Game` (with `ScoringRule`s), `EventTemplate`, and `GameEvent`. A `GameEvent` contains everything about a started event: `Team`s with `Member`s, the `Agenda` (`MatchItem` with its own copy of the `Game` and its `MatchState`, or `BreakItem`), PIN hashes, and the finish / reveal / archive times.
- **Commands are methods on `GameEvent`** (`StartMatch`, `AddScore`, `DecideClaim`, `EndMatch`, `Certify`, …). Each one checks the event phase and its arguments, and throws a `DomainException` with a stable `Code` (e.g. `score.limitReached`) when it is not allowed. The web app translates the codes into English or Hungarian messages.
- **Time is a parameter:** every method that depends on time takes `now`. There is no hidden clock, so tests can step through time.
- **Derived state is computed, not stored:** phase (`EventPhase`), match status, time left, scores, the first team bonus, the tie prompt, the "all teams finished" prompt, schedule estimates and results are all calculated from the stored facts (start times, extensions, pauses, the score log, decisions). Stored state stays small and cannot get out of sync.
- **Time based transitions:** `GameEvent.Advance(now)` applies everything due by `now`: hot seat rounds and spy swaps, the end of the time, breaks starting after certification, breaks ending, and scheduled match starts. Transitions use the exact moment they were due, not the moment `Advance` ran, so the clock stays accurate even if the ticker is late.
- **Logic helpers** in `Logic/`: `MatchClock` (match time excluding breaks and ended periods), `Scoring` (totals and breakdowns, limits, claims, member scores), `HotSeat` (rotation, role tags), `Schedule` (agenda time estimates), `Results` (match and event winners, draws).

### Key rules encoded in the domain

- The match time excludes breaks during the match and the time between an end and a resume.
- Time up ends the match on its own. If the scores are tied, the match is still ended (`EndReason.TimeUp`), and the tie prompt is derived from it until the referee adds overtime (a resume with extra time) or certifies the draw.
- Score entries have client generated ids, so an entry sent twice is ignored, also once the match it was counted in is over (the ids of every match are checked). Removing an entry marks it removed, nothing is deleted.
- The phone's scoring commands (score, minus, report, cancel a report) name the match they were made in. A command for a match which is over is refused with `score.matchOver`, so a tap queued on an offline phone never lands in the next match (which may play the same game, with the same rule ids).
- Limits: names (team, member, event, game, rule, template) are at most 40 characters (`name.tooLong`), a change of time (match time, a running break, overtime) at most an hour (`time.tooMuch`), a break at most 4 hours (`break.tooLong`); templates have 2 teams (`template.maxTeams`). A team saves at least one member (`team.noMembers`), and the first match starts only when every team has a member who plays (`teams.noMembers`).
- Objectives are claims (`Pending`, `Approved`, `Rejected`). The first team bonus goes to the earliest approved claim, so it moves automatically when a claim is rejected.

## Server (`Gameboard.Server`)

- **Event service** (`Events/EventService`): loads all events into memory at start. Each command runs under that event's lock on a copy of the event: it calls `Advance(now)`, runs the domain command, saves the copy, which then replaces the in-memory version, and publishes the new version (`IEventPublisher`, implemented by `LiveUpdates`). So a rejected command or a failed save changes nothing, and readers (sessions, snapshots) never see a half changed event. A command which changes nothing (a sign in of the phone which already has the session, an entry sent twice) does not write the file. Every saved change increments the event's **revision** (in memory, from 0 after a restart), which the views carry as `version`. A phase which changes with time alone, without a new fact (a queued break starting or ending during a match), is published too, with the same revision.
- **Request ids:** a command may carry an `X-Request-Id` header (a GUID chosen by the client). A command sent again with the same id (a retry after a lost answer, an offline phone sending its queue, a double tap) is not run again: it gets the first run's answer, a refusal (`DomainException`) included, so a command refused when it was sent is never run later; a failed save is not remembered, its retry runs. The id is looked up before anything else, so the retry of an event's removal still gets `204`. The id is combined with the method and path, so it is scoped to the endpoint; the last 200 per event are kept in memory. Score entries, claims, members and agenda items also carry ids chosen by the client, so they are idempotent without the header.
- **Ticker** (`Live/Ticker`): a background service which runs an empty command (so `Advance(now)`) on every live event (active, not finished, not archived) every 200 ms on the injected `TimeProvider`; the event service saves and publishes what changed. A failing event is logged and tried again on the next tick.
- **Time:** `TimeProvider` is injected everywhere. Integration tests use `FakeTimeProvider` to play through a whole match in milliseconds.
- **REST commands:** minimal API endpoints grouped by role. `DomainException` becomes a `400` problem response with the code in `code` (`404` for `*.notFound` codes), see `Api/ApiProblem`. A body which cannot be read (not JSON, wrong types, a required property missing, another content type) is a problem with the code `request.invalid` (`400`, `415` for another content type) in every environment; other error answers without a body (e.g. an unknown address) become problems without a code. JSON uses the domain settings (`DomainJson.Configure`: camelCase, enums as camelCase strings, computed properties left out) for HTTP and SignalR. Commands answer `204` and the client waits for the pushed view. Durations in requests and views are whole or fractional seconds.
  - `/api/admin` (reading is anonymous, changing needs the admin session): `GET games`, `GET|PUT|DELETE games/{id}`, `POST games/{id}/restore`; the same for `templates`, plus `POST templates/{id}/start {eventId}` (planned for today at the template's time, local time; the id chosen by the browser makes it idempotent); `GET events` (summaries for the event cards; between the finish and the reveal the totals are left out unless the request has the admin session), `GET events/{id}` (the admin view), `PUT events/{id}/details`, `POST events/{id}/agenda`, `DELETE events/{id}`, `POST events/{id}/restore`, `POST events/{id}/archive`. Games and templates are saved whole with `PUT` and an id chosen by the browser; a new version of a game must keep every rule of the old one (`rule.deleted`, rules are deactivated instead).
  - `/api/events/{id}` (anonymous): `GET` (the screen view), `GET photos/{photo}.jpg`, `POST teams` (create a team with its PIN and members; answers the team id and the session token).
  - `/api/events/{id}/team` (team session): `GET view` (team view), `PUT members` (the whole member list as a draft: new, renamed, removed, reordered, active, photo consent and photos), and under `matches/{match}` (the match the phone scored in): `POST scores {entryId, ruleId, memberId?}`, `POST rules/{rule}/remove-last`, `POST claims {entryId, ruleId}`, `DELETE claims/{rule}`.
  - `/api/events/{id}/referee` (referee session): `GET view` (referee view), `PUT teams/{team}/approval`, `DELETE teams/{team}`, `POST match/start`, `PUT match/start-at-schedule`, `POST match/time`, `POST|DELETE match/break`, `POST break/adjust`, `PUT|DELETE claims/{entry}` (decide, undo), `POST match/keep-playing`, `POST match/end`, `POST match/resume`, `POST match/abandon`, `POST match/certify {adjustments}`, `POST agenda`, `POST finish`, `POST reveal`.
  - **Agenda drafts** (`Api/AgendaChanges`): the referee's and the organizer's agenda editors send their whole draft as a list of steps (`move`, `remove`, `breakDuration`, `addMatch`, `addBreak`, `include`, `exclude`, `replay`, `game`) which is applied at once: every step or none.
  - **Member photos** (`Api/MemberPhotos`): sent in the member draft as base64 JPEG (a data URL is accepted), at most 1 MB, checked for the JPEG signature. Every new photo gets a new file `photos/{event}/{photo id}.jpg` (so a cached old picture is never shown for a new one), and the files no member uses any more are deleted after the save.
- **SignalR hub** (`Live/EventHub`, `/hubs/events`): the client connects with its session token (`access_token` query parameter for WebSockets, or the `Authorization` header) and invokes `Join(eventId, role)` with `screen`, `team`, `referee` or `admin`; the answer is `{ view, error }` with the full snapshot of its view (or a session error code). After that it gets `view` messages with the full view whenever the event changes, and `ended` with a code when its session is no longer valid (`session.revoked` after a sign in on another phone, `session.ended`, `event.notFound` for a removed event), after which it is dropped. On every reconnect the client joins again and gets a new snapshot. A client keeps the view with the highest `version` (equal versions, which a phase changed by time alone has: the one with the later `serverTime`, whatever order they arrived in) and resets that after a reconnect, as the revision restarts with the server. A snapshot (`GET` of a view, the answer of `Join`) reads the revision before the event (`EventViews.Current`), so its content can be newer than its version but never older.
- **Views** (`Live/Views`, `Live/EventViews`): complete snapshots shaped per role, with `version` and `serverTime` (so the phones count down with the server's clock): event details, phase, teams and members (photo URLs), the agenda with estimated times and results, the current match (time left, rounds, roles, queued and active breaks, per team totals and the breakdown per rule), and the break. The screen and team views never contain PIN hashes or session ids, the screen, referee and admin views carry the score log (the screen's heat effect needs it), a team view contains only its own breakdown and no score log, the event totals stay hidden from the screen and teams once the event is finished until the winner is revealed; the referee view adds the claims waiting for a decision; the admin view adds the match's own copy of the game of every match (`Source`, switched off rules included, for "Edit rules").
- **Live updates** (`Live/LiveUpdates`): builds the views of a new version once per role (and team) and checks every connection's session. Each connection has its own sender which sends one message at a time; a message arriving while one is being sent replaces the waiting one (only the latest view matters), so a slow or silently offline phone holds up no one else.
- **Sessions** (`Security/`): signing in with a PIN (or setting it) returns a token stored on the device and sent as `Authorization: Bearer <token>`. The token is the session as JSON with an HMAC-SHA256 signature (`SessionTokens`, the key is in `settings.json`, so tokens survive restarts and imports). Each team and the referee has one active session, whose id is stored in the event (`Team.SessionId`, `GameEvent.RefereeSessionId`): a sign in on another phone replaces it, and the old phone gets `401 session.revoked` ("Signed in on another phone"). The phone sends a device id it keeps in local storage, which becomes the session id, so the same phone signing in twice (double tap, retry, second tab) keeps its session; the same goes for setting the PIN: the phone holding the session may send the same PIN again and gets its session back (`pin.alreadySet` for anyone else). The admin has no device id: on `pin.alreadySet` after a double tap or a retry, the admin page signs in with the same PIN. A PIN reset, a removed team or a removed event gives `401 session.ended` (sign in from the start). The admin unlocks editing with the admin PIN, which gives an admin session for that browser; admin sessions are not limited in number and stay valid while the admin PIN is the same (the token carries a stamp of the PIN hash), so "Reset admin PIN" in the settings window ends all of them. A session authentication handler checks the token on every request; the policies `Admin`, `Referee` and `Team` require the role, and a referee or team session only works for the `{eventId}` of its route (`403 session.forbidden` otherwise).
- **PINs:** 6 to 12 digits, hashed with PBKDF2-SHA256 (100,000 iterations, random salt, `pbkdf2-sha256$iterations$salt$hash`). After 5 wrong PINs in a row, signing in to that team, referee or the admin is locked for a minute (`429 pin.locked` with `retryAfterSeconds`, wrong PINs give `400 pin.wrong` with `attemptsLeft`). Attempts count from the moment they start, so a burst of requests cannot get past the limit; an attempt which only has to wait for others still being checked gets `429 pin.busy` with a `retryAfterSeconds` of 1, not a lockout. The counts are in memory. The PIN check (PBKDF2) of a team or referee sign in runs outside the event's lock; under the lock the sign in only checks that the PIN hash is still the one checked, so wrong PINs never hold up the event's commands. A reset clears the hash and the session, and the next phone sets a new PIN. Endpoints: `GET|POST /api/admin/pin`, `POST /api/admin/sign-in`, `GET /api/admin/session`, `DELETE /api/admin/events/{id}/referee/pin`, `DELETE /api/admin/events/{id}/teams/{team}/pin`, `GET|POST /api/events/{id}/referee/pin`, `POST /api/events/{id}/referee/sign-in`, `GET /api/events/{id}/referee/session`, `GET|POST /api/events/{id}/teams/{team}/pin`, `POST /api/events/{id}/teams/{team}/sign-in`, `GET /api/events/{id}/team/session`. The desktop app resets the admin PIN in process (`SessionService.ResetAdminPinAsync`), there is no endpoint for it.
- **HTTPS:** a self-signed root certificate valid for 20 years is created on first start (`certificates/root.pfx`, included in exports; recreated only when it expired, a damaged one stops the start with its name). It signs the server certificate, created when the first connection comes in after each start, and again when a connection comes in on a local address the certificate does not cover (an address the machine got later: a hotspot, another network, a new DHCP lease). It is valid for `localhost`, the machine name, the full host name, `<host>.local` (mDNS), the host name with each DNS suffix (primary, and per network such as `.lan` from DHCP), and every current address of the machine, for 397 days (within the root) with the server authentication usage, as iOS and Android require. The website listens with HTTPS only, on every address, on the port of the settings (the launch profile's addresses are replaced). Phones install the root once.

## Storage

JSON files in the data folder (by default under the app's local data folder):

```
data/
  settings.json            port, admin PIN hash, session key, default language
  games/{id}.json
  templates/{id}.json
  events/{id}.json         the whole GameEvent
  photos/{event}/{photo}.jpg  member photos, a new id for every new picture
  certificates/root.pfx    HTTPS root certificate with its key (the folder takes .pfx, .cer, .crt, .pem, .key)
data.lock                  held while a Gameboard uses the folder
```

- **Code:** `Gameboard.Server/Storage`. `DataStore` owns the data folder: `Games`, `Templates` and `Events` (`DocumentCollection<T>`: every document in memory, `SaveAsync` writes its file and then replaces the in-memory version), `Settings` (`AppSettings`, created with the defaults on the first start, changed with `UpdateSettingsAsync`, which runs one update at a time), the certificate files, `Photos` (`PhotoStore`), `ExportAsync` and `ImportAsync`. `SafeFile` does the safe writes and the recovery, `FileRetry` the retries, `DataLayout` knows the paths. The data folder is set with `Storage:DataFolder` (default `%LOCALAPPDATA%\Gameboard\data`).
- **Files:** only stored facts are written (`DomainJson` skips every property without a setter, such as `ActiveTeams` or `Matches`), indented and with accented letters as they are, so people can read and edit them. Reading rejects null where the model does not allow it.
- **Safe writes:** a new version is written and flushed to `x.new.json`, then `x.json` is renamed to `x.old.json`, `x.new.json` to `x.json`, and `x.old.json` is deleted. The write is committed (the in-memory copy is updated) once `x.new.json` is `x.json`; if the final rename fails, `x.old.json` is renamed back, so a failed write changes nothing. Deleting `x.old.json` afterwards is best effort: a leftover is logged and removed later.
- **Recovery:** every file access (reads too) takes a lock per path and first recovers an interrupted write of that file, so readers never see a half swapped file and a write always starts from the last complete version. A `.new` without `.old` is partial and dropped, `.old` + `.new` without the main file is a swap to finish, a lone `.old` is restored, and a leftover `.old` or `.new` next to the main file is deleted. On start this runs for every data file. Only temporary files of the layout's files are touched, and each action is logged. A briefly locked file (antivirus, indexer) is retried for about 5 seconds, with the delays on the injected `TimeProvider`.
- **Loading:** the server loads the store before it serves anything. The store first locks the folder (`data.lock` next to it, opened exclusively and deleted on close, released when the store is disposed), so a second server or tray app stops with "The data folder … is used by another Gameboard" before it recovers or touches anything. A file which cannot be read stops the start with an error naming it, nothing is dropped silently. Files outside the layout are ignored.
- **Export** zips the data files (read under their locks, so a file being saved is exported in its complete version; a file caught mid-swap is listed by its main name; temporary and stray files left out, archived events without photos). **Import** replaces the data folder while the website is stopped (after an optional backup export), then the website restarts; it takes the same folder lock. The zip is validated first (only the layout's paths, no `..` or rooted paths, `settings.json` required, at most 64 MB per file and 1 GB in all, every document must load, errors name the file as it is in the zip), extracted to `data.import-new` next to the data folder and swapped in (`data.import-old`) with the same protocol as a file, so a crash leaves either the old or the new data. If anything fails, the staging folder is removed and the data folder is unchanged. Folders next to the data folder with other names (a `data.old` backup made by hand) are never touched.
- **Archiving** an event clears the member pictures and freezes the event in the domain, then the store deletes its photos folder (finished on the next start if it was interrupted).

## Web app (`web/`)

- Angular standalone components with signals. One app, routes per screen:
  - `/screen/:event`: the big screen (event start, scoreboard, break, match end, results).
  - `/team/:event`: the team controller.
  - `/referee/:event`: the referee controller.
  - `/admin`: games and events, editors.
- **Live state:** a connection service wraps the SignalR client. It keeps the latest snapshot in a signal, reconnects with backoff, and resyncs on reconnect. While disconnected it shows the "Reconnecting…" popup.
- **Commands** are plain HTTP calls. The UI waits for the pushed state, so all screens show the same truth.
- **Shared phone components:** slide to confirm, confirmation sheet, PIN keypad, fixed footer layout.
- **Big screen:** laid out on a 1920 × 1080 reference and scaled as a whole like a game HUD (`scale = min(width / 1920, height / 1080)`). The background and effects always fill the screen, whatever its aspect ratio.
- **Effects:** a separate renderer (WebGPU, WebGL 2 fallback) on a canvas behind the UI and a transparent one in front, fed with score events and team heat.
- **Languages:** English and Hungarian translation files, switched at runtime, the choice stored per device.

## Desktop (`Gameboard.Desktop`)

A WinUI 3 app packaged as MSIX. It starts the ASP.NET Core server in the same process, shows the tray icon (open scoreboard, settings, quit) and the settings window (status, language, port, certificate export, admin PIN reset, export / import, about). The MSIX manifest declares the firewall rule for the website port.

## Testing

| Level | What | How |
|---|---|---|
| Domain unit tests | Every rule in design.md, with time stepped explicitly | xUnit |
| Server integration tests | Commands over HTTP, results observed through a SignalR client, time driven by `FakeTimeProvider`, storage in a temp folder | xUnit + `WebApplicationFactory` |
| Web unit tests | Components and services (slide control, heat, formatting, i18n) | Vitest |
| End to end | Whole event workflows with several browser contexts at once | Playwright |
| Manual | Real phones against the desktop app, checklist in plan.md | – |

Run everything with `./test.ps1`.
