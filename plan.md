# Gameboard implementation plan

This plan splits the implementation of [design.md](design.md) into modules (structure: [architecture.md](architecture.md)). Each module is built and tested before the next one starts. Every task lists the tests that prove it works. Modules depend only on the ones before them.

## Tech stack

| Area | Choice |
|---|---|
| Server | .NET 10, ASP.NET Core minimal APIs, SignalR |
| Storage | JSON files in the data folder: one file per game, template and event, a settings file, and a photos folder. Safe writes: write `x.new.json`, rename `x.json` to `x.old.json`, rename `x.new.json` to `x.json`, delete `x.old.json` |
| Time | `TimeProvider` everywhere (fake time in tests) |
| Web UI | Angular 21 (22 needs Node 24.15, see Decisions), standalone components, signals, `@microsoft/signalr` client |
| Desktop | WinUI 3 tray app and settings window, MSIX package |
| .NET tests | xUnit, `Microsoft.Extensions.TimeProvider.Testing`, `Microsoft.AspNetCore.Mvc.Testing` |
| Web tests | Vitest (Angular unit tests), Playwright in Microsoft Edge (end to end, several browser contexts at once) |

## Repository layout

```
Gameboard.slnx
src/Gameboard.Domain/         entities and pure game logic, no I/O
src/Gameboard.Server/         ASP.NET Core host: file store, services, endpoints, hub, static web files
src/Gameboard.Desktop/        WinUI 3 tray + settings, hosts the server, MSIX
tests/Gameboard.Domain.Tests/ unit tests of the game logic
tests/Gameboard.Server.Tests/ integration tests: HTTP + SignalR against a temp data folder
web/                          Angular workspace (unit tests next to the code)
e2e/                          Playwright workflows (big screen + team phones + referee phone)
test.ps1                      run every test suite with coverage
```

## Module overview

| # | Module | Delivers | Tested by |
|---|---|---|---|
| M0 | Foundations | Solution, projects, scripts, conventions | Build + empty test run |
| M1 | Domain logic | Scoring, match clock, hot seat and spies, agenda schedule, results, event lifecycle | Unit tests |
| M2 | Persistence | JSON file store with safe writes and recovery, export / import zip | Integration tests (temp data folder) |
| M3 | Security and sessions | PINs, lockout, one phone per team / referee, admin PIN, HTTPS certificate | Unit + integration tests |
| M4 | Server API and live updates | Admin REST API, team and referee commands, SignalR hub, ticker | Integration tests (HTTP + SignalR, fake time) |
| M5 | Web foundation | App shell, routing, i18n EN / HU, live connection, reconnect popup, slide to confirm, HUD scaling | Vitest |
| M6 | Team controller | Join, setup, edit, live scoring, waiting screens | Vitest + Playwright |
| M7 | Referee controller | Sign in, event control, live match, certify, agenda | Vitest + Playwright |
| M8 | Big screen | Event start, scoreboard, break, match end, results, sound | Vitest + Playwright (screenshots) |
| M9 | Visual effects | WebGPU / WebGL fire, embers, ash, heat | Vitest (heat) + manual |
| M10 | Admin pages | Games and events, game editor, event editor, manage event, archive | Vitest + Playwright |
| M11 | Desktop host | Tray, settings window, MSIX, firewall, certificate export | Manual + smoke test |
| M12 | Workflow testing | Full event end to end, manual test pass | Playwright + manual checklist |

## M0 · Foundations

- [x] 0.1 Solution with the projects above, .NET 10, nullable and warnings as errors.
- [x] 0.1b Central package versions (`Directory.Packages.props`), and `nuget.config` restoring only from nuget.org (mapped source).
- [x] 0.2 `.gitignore`, `.editorconfig`.
- [x] 0.3 `test.ps1`: runs every test suite with coverage and lists the lines not fully covered (web tests join in M5). Building is plain `dotnet build`.

Tests: the build passes and the (empty) test projects run.

## M1 · Domain logic

Pure C# in `Gameboard.Domain`. Methods take the current time as a parameter, so tests can step through time.

- [x] 1.1 **Scoring rules**: objective, finish, positive, negative, streak; limit; first team bonus (earliest approved claim, moves on when it is rejected); per member attribution.
  Tests: points per rule type, limit caps counting, first team bonus moves to the next team after a rejection, pending / rejected claims do not count, certified adjustments, member scores (zero and negative hidden), streak points.
- [x] 1.2 **Match clock**: planned length, extensions (−5 / +5 / +10 / +15), overtime, breaks inside the match (pausing), end, resume (time continues), time left, end time.
  Tests: time left over time, extensions move the end, pauses do not count, ended match stops the clock, resume continues from the stop, overtime after a tie.
- [x] 1.3 **Match ending**: time up (ends on its own, or the tie prompt), referee end, all teams finished prompt, abandon, undo end.
  Tests: time up with different scores ends the match; a tie stops it and waits; overtime restarts it; all finished raises the prompt and "keep playing" dismisses it; abandon only on ended, uncertified matches.
- [x] 1.4 **Hot seat and spies**: rotation from the design (1, 2, 3, n members, disabled members, members added mid match), round timing, the status tags (Playing → spy, Next player, …), spy swaps without hot seat, queued break at round end.
  Tests: the 6 round table of the design, 1 and 2 member teams, disabling the current player / spy, adding members, free play spy swap interval.
- [x] 1.5 **Agenda schedule**: times computed from the planned start, actual starts, delays (long matches, certification time), start at schedule, "Starting soon", auto breaks after certification, break adjustments, reorder / remove / add / exclude / replay.
  Tests: times shift after a long match, a break starts on certification, a scheduled match starts when the break ends, an unscheduled one shows "Starting soon", replay excludes the original.
- [x] 1.6 **Results**: match winner or draw, abandoned and excluded matches, event totals, matches won, event winner or shared win.
  Tests: totals over active matches only, draw gives no match win, equal totals give a shared win.
- [x] 1.7 **Event lifecycle**: phases (before event, match running, match paused, match ended, break, waiting for the match, all played, finished, revealed; archiving is a flag set by the organizer in M4), team approval, registration closing, the allowed commands in each phase.
  Tests: command allowed / rejected per phase, first match blocked until all teams (at least two) are approved, registration closes when the first match starts, finish and reveal order.

## M2 · Persistence

- [x] 2.1 File store (`Gameboard.Server/Storage`): games, templates and events as JSON files (following the design's data structure), settings, photos; loaded into memory on start, each document written atomically when it is saved. The command lock per event belongs to the event service (M4).
  Safe write: write and flush `x.new.json`, rename `x.json` to `x.old.json`, rename `x.new.json` to `x.json`, delete `x.old.json`. On start, interrupted writes are recovered: a `.new` without `.old` is a partial write and is deleted; `.old` + `.new` without the main file means the swap was interrupted after the new file was complete, so it is finished; a leftover `.old` next to the main file is deleted.
  Tests: a crash simulated at each step recovers the right version; reload after restart gives the same state; a briefly locked file (antivirus) is retried.
  Tests: save and load a full event; IsActive soft removal; copies on event start do not change with the template.
- [x] 2.2 Export / import zip (JSON + photos + certificate), photos removed when archived.
  Tests: export then import gives the same data; import replaces everything; archived events export without photos.

## M3 · Security and sessions

- [x] 3.1 PIN hashing (PBKDF2), minimum 6 digits, attempt limit and lockout.
- [x] 3.2 Sessions: a signed token per device; one active session per team and for the referee (signing in revokes the other); admin PIN for editing.
- [x] 3.3 PIN reset by the organizer (team, referee), first-run admin PIN, admin PIN reset from the desktop.
- [x] 3.4 Self-signed root certificate (long lived) and the server certificate signed by it.

Tests: wrong PINs lock out, a second sign in revokes the first session, reset lets the next phone set a PIN, admin endpoints need the admin session, certificate chain validates.

Also checked against the running server: curl and OpenSSL over the LAN address with only the exported root trusted, and Chromium (Edge) phone contexts driving every sign in workflow (two phones, lockout, offline, reset, double tap).

## M4 · Server API and live updates

- [x] 4.1 Admin REST API: games, rules, templates, events (CRUD, remove / restore, start, archive, PIN resets).
- [x] 4.2 Team commands: create team, sign in, edit members and order, add / remove score, report / cancel objective.
- [x] 4.3 Referee commands: approve / remove team, start match (now / at schedule), time changes, breaks, claims, end / undo / abandon, overtime, certify, agenda edits, finish, reveal.
- [x] 4.4 SignalR hub: role based views (big screen, team, referee), full snapshot on connect, change notifications, reconnect resync, idempotent score entries (client ids).
- [x] 4.5 Ticker: applies time based transitions (time up, hot seat rounds, queued breaks, scheduled starts) using `TimeProvider`.

Tests: each command over HTTP with the resulting state checked through a SignalR client; time based transitions with fake time; a duplicate score entry is ignored; a revoked session gets "signed in elsewhere".

Also checked against the running server: Edge contexts (admin desktop, 21:9 big screen, two team phones, two referee phones) with the SignalR browser client driving a whole event in real time, including double clicks and taps, an offline team phone resending its entry, a second referee phone, queued breaks, a scheduled start and time up. This found two bugs, both fixed and covered by tests: a match started at schedule was started again after it ended (an endless loop under the event lock), and one connection that took no updates held up every other connection of its event.

Review and manual test fixes (each covered by tests, then repeated against the running server with Edge contexts): scoring commands name their match, so a queued or resent entry, minus or claim of an earlier match never counts in the next one; refused commands are replayed for their request id, and the id is looked up before the event (a retried removal gets its 204); snapshots read the revision before the event; limits on names, time changes, breaks and teams per template; teams need members; anonymous event cards hide the totals before the reveal.

## M5 · Web foundation

- [x] 5.1 Angular workspace, routes per screen (`/screen/:event`, `/team/:event`, `/referee/:event`, `/admin`), API client, served by the server in production, proxied in development.
- [x] 5.2 i18n EN / HU with runtime switching and per device storage, number formats.
- [x] 5.3 Live connection service (SignalR, reconnect with backoff, snapshot resync), "Reconnecting…" and "Signed in on another phone" popups.
- [x] 5.4 Shared phone components: slide to confirm, confirmation sheet, PIN keypad, fixed footer layout.
- [x] 5.5 Big screen HUD scaling (1920 × 1080 reference, aspect ratio handling).

Tests: Vitest for every service, component and page (100 % of lines and branches); server integration tests for the static files, the app's addresses and the client settings; Playwright (`e2e/`, run by `test.ps1`) against the real server: routes, deep links and reloads, not found pages, language switching and storage, number formats, slide to confirm with touch and mouse, the confirmation sheet with a failing action, the PIN keypad with taps and the keyboard, the fixed footer at 390 × 844 and 360 × 740, a team phone going offline (popup, then catching up with a change made meanwhile), a phone signed out by another phone, the big screen at 1920 × 1080, 2560 × 1080 and 1600 × 1200 (scale, no scrolling, live updates, reconnecting popup).

Also checked by hand in Edge (Playwright screenshots of every screen at the phone and big screen sizes, EN and HU): the UI kit, the sheet, the popups, the screen and the admin page. A finger dragged too fast is taken by Chromium as a fling, and the next tap only stops it (no click): the end to end helper drags at a person's pace, a real phone behaves the same way.

Review and manual test fixes (each covered by unit and end to end tests, then repeated in Edge against the running server with screenshots): the reject slider needed the whole way (its travel was computed from the knob's left offset, so a 1 px drag confirmed it); a slider disabled while dragged goes back; the sheet says "Sending…" while the action runs, takes the focus (Tab stays inside, focus returns to the opener) and the keypad behind it ignores the keyboard; requests time out after 5 s per attempt and fail as offline after 16 s; reconnect attempts time out after 12 s; a removed event is looked for again (every 10 s and with "Try again"), and joining it gives `event.notFound` for every role; "Signed in on another phone" names the team after a reload (remembered name, or a text without it); sessions which are not valid for the event say so; the language follows other tabs; local storage removals by other tabs are seen; landscape phones get a 6 × 2 keypad; long names wrap; mistyped addresses opened in the browser show "Page not found"; a screen whose code cannot be loaded is loaded as a page; `test.ps1` clears its environment variable when the end to end tests fail.

## M6 · Team controller

- [x] 6.1 Join page (teams, PIN, PIN reset, registration closed), team setup with members, photos and consent.
- [x] 6.2 Team edit (locked fields, on / off switches, order), drafts with slide to save.
- [x] 6.3 Live scoring (hot seat, free play "Who scored?", limits, objectives report / cancel).
- [x] 6.4 Waiting screens (before event, break, match ended, event finished).

Tests: Vitest for every service, component and screen of the team controller (100 % of lines and branches: the sign in with wrong PINs, lockout and reset, the setup and edit drafts, the photo crop, the drag order, the score queue offline, refused and after a reload, double taps, the waiting screens of every phase); server integration tests for the `X-Event-Version` header and the photo consent in the views; Playwright (`e2e/tests/team.spec.ts`) with touch emulated phones against the real server: creating a team with a photo and the order, the PIN sign in, a wrong PIN, a PIN reset and a second phone taking the team, the edit with order, switches and slide to save, scoring with hot seat, limits, objectives and the referee's approval, a lost answer counted once, an unreachable server with taps kept over a reload, and the event going through report, break, free play "Who scored?", finish and reveal (the referee through the API until M7).

Also checked with Playwright screenshots (EN and HU) at 390 × 844, 360 × 740, 1920 × 1080, 2560 × 1080, 1600 × 1200 and desktop sizes: the team list, sign in, setup with a long name and members, the photo crop, the edit screen, the scoring screen with hot seat and free play, "Who scored?", the paused match and every waiting screen. Fixes from this: the color swatches wrapped on 360 px phones, the scoring header cut the team name on 360 px phones (the Team button shows only its icon below 380 px), and the scores of an ended match read "0 0" (now "0 : 0").

Review and manual test fixes (each covered by unit and end to end tests, then repeated against the running server with Playwright screenshots): the edit draft survived "Sign in again" and could delete what another phone added (now tied to the session); drafts were lost on a reload or the back button (now on the device, Cancel asks); taps refused after the match ended were dropped silently (a notice over every screen now counts them), and unsent taps of a phone signed out elsewhere are counted on its popup; "Team Orange" was cut on 390 px phones; an equal score read "0" (now "±0"); the score line ignored waiting taps; the spy swap countdown ran during a break; "Nobody" playing after the player was switched off; the PIN lockout did not count down and the keypad kept sending; the consent was ticked by picking a photo; "Swipe for more players" depended on the number of members instead of the overflow; a draft made before the first match could not be saved after it started; "Sign in again" went to the team list; the event score card wrapped the names unevenly; the before event text promised switches; small text fixes (HU "Jelentem", the lost event margin).

## M7 · Referee controller

- [x] 7.1 Sign in / set PIN, event control per phase (team approval, start now / at schedule, break adjustments, finish, reveal).
- [x] 7.2 Live match (time changes, breaks, claims queue, team reports, prompts, end / undo / abandon).
- [x] 7.3 Certification (adjustments, result line, draw, resume for overtime).
- [x] 7.4 Agenda editor (draft, reorder, add, exclude, replay, slide to save).

Tests: Vitest for every service, component and screen of the referee controller (100 % of lines and branches: the page's guards and screen switching, quick actions once per tap with the reason of a refusal, the confirmation sheets with one request id over their retries, every phase of the event control with its agenda statuses, the live match with time changes, breaks (queued for hot seat), prompts and the team reports, the claims queue with approve, reject, failures and undo, the certification with corrections kept over a reload, objectives, first team bonus, draws, overtime and abandon, and the agenda editor's draft against an agenda that moves on, with reorder by drag and keys, add, remove, break lengths, exclude, restore, replay, totals and saving); a server integration test for the claims' match time; Playwright (`e2e/tests/referee.spec.ts`) with touch emulated phones against the real server: setting the PIN, approving the teams, starting, deciding the teams' claims, time and break changes, ending, certifying with a correction kept over a reload, the break after it; a tie with overtime and a certified draw; abandoning a match and replaying it with a drag in the agenda; dropping the rest of the agenda, finishing and revealing; a second referee phone, signing in again and signing out; a lost request sent again and run once.

Also checked with Playwright screenshots (EN and HU) at 390 × 844, 360 × 740, 1920 × 1080, 2560 × 1080, 1600 × 1200 and 1280 × 720: the PIN screens, the event control before the event, after a match, on a tie, in the break, with all matches played and finished, the live match with claims, the certification, the agenda editor with unsaved changes and both of its sheets. Fixes from this: the team rows squeezed the team names to a letter per line on 360 px phones in Hungarian (the buttons now go below the name when there is no room), "Start at" wrapped in Hungarian, and the agenda editor cut a break's length next to its − / + buttons (titles now wrap).

Review and manual test fixes (each covered by unit and end to end or server tests, then repeated against the running server with Playwright screenshots): the same command of a screen's slider sent again after it ran reused its request id, so the server answered with the first result and did nothing (approve, undo, approve again; the same corrections on the next certification; the same agenda changes twice); saving the agenda dropped the changes made while it was sent; "Start at HH:MM" for a time which had passed started the match at that time, so the teams lost playing time; the "Up next" break after an ended match said "ends at" its start; the score line broke team names inside a word on 360 px phones and over two lines at 390 px; a break length changed in a draft still showed after the break started and was dropped silently on save (now dropped at once with a note); a team which cancelled a report after a rejected one was shown the rejection again. Smaller ones: the resume button on the certification followed the corrected scores instead of the tie the server resumes from; claim times did not say "match time" and the team reports showed the time of day; an abandoned match which was replayed read "Excluded" on the event control; "Sign in again" on the certification went to the event control; the event control did not say when the agenda editor has unsaved changes; NG0953 after saving the agenda (the slider was reset after it was gone); the footers covered most of a phone held sideways (the page now scrolls as a whole below 520 px height) and the certification footer showed two notes for a draw; texts and colors of the mockups ("Needs your decision · 1 of 3", "Start break", "Slide to certify both teams", "All played", the green "Next" and yellow "Not certified" agenda tags).

## M8 · Big screen

- [x] 8.1 Event start (QR codes, teams, agenda).
- [x] 8.2 Scoreboard (panels, breakdown, members, hot seat section, game modes, last minute red, sound and "Tap to enable sound").
- [x] 8.3 Break / Starting soon, match end (win, draw, abandoned), results (before reveal, revealed, tie).

Tests: Vitest for every part of the big screen (100 % of lines and branches): the screen of every phase and the minute of the match end into the break, the side glows, the event start with the QR codes of the site address (asked again every 30 s, kept on errors), free slots, large teams and the agenda's game modes, the scoreboard with its clocks (last minute, overtime), "Up next" / "Later", the breakdown of objectives, claims, first team bonus, corrections and penalties, smaller rows for many rules, every member role, the spy swap and the hot seat round with the ticks and the gong, the break, "Starting soon" and the break in a match with standings and the agenda strip, the match end (waiting, tie pending, win, draw, abandoned, leads, stars, up next), the results before and after the reveal (winner, tie, fewer matches won, match cards) and "Tap to enable sound" (overlay, button, enabling, a refused resume, no Web Audio); server tests for `GET /api/site-address` (the host, the laptop's LAN address, filtering, gateways, ports); Playwright (`e2e/tests/screen.spec.ts`) at 1920 × 1080, 2560 × 1080 and 1600 × 1200 against the real server: the HUD scale, the event start with its QR codes, teams and agenda, and a whole event on the screen driven through the API (the sound prompt and its tap, the live scoreboard with reports and an approved claim, the match end before and after the certification, the break a minute later, "Starting soon", an abandoned match, the results before and after the reveal), teams of 10 and 17 members with ten breakdown rows on the scoreboard and the revealed results (nothing overlaps or leaves the screen), "Tap to enable sound" clear of the content of the event start, a free play scoreboard, the match end and the break, each step without scrolling and with a screenshot kept with the test results.

Also checked with Playwright screenshots (EN and HU) at 1920 × 1080, 2560 × 1080, 1600 × 1200 and 1280 × 720 against the running server, next to the mockups: the event start (one team, two teams, large and very large teams), the scoreboard in hot seat, free play with spies and together, a break in the match, the match end waiting, certified, drawn and abandoned, the break, "Starting soon", the results before the reveal, revealed and tied. Fixes from this: the agenda of the event start cut the game mode ("Hot seat · spies · 60 s r…", now without the round length), the members of large teams ran off the event start (now smaller from seven members on), a single match card of the results stretched over the whole width (cards are at most 22rem, centered), and the match end and results left the free height of 4:3 screens and short breakdowns below the content (now shared above and below it).

Review and manual test fixes (each covered by unit and end to end tests, then repeated against the running server with Playwright screenshots in EN and HU at 1920 × 1080, 2560 × 1080, 1600 × 1200 and 1280 × 720): large teams (8 to 17 members) with long breakdowns drew the breakdown over the members of the scoreboard at 16:9 and 21:9, and ran the final results off the screen (members cut, no "Thank you for playing!", a trophy 0 px high with a long winner name); "Tap to enable sound" covered the stars of the match, the last member of a free play scoreboard and long agenda strips; Team Blue's hot seat order was mirrored, and read backwards when it wrapped; a tap on a touch screen outside the button did not enable the sound; the gong of a round which ended with a queued break could be lost; after a break at the end of the agenda the screen showed the result of the last match again; the match end said "Break · 2 min" for a break which had started, and "complete" for an abandoned match; the agenda strip ticked an abandoned match; the team phone showed the scores of an abandoned match; long team names were cut without "…" in the event totals and wrapped the stars' labels; the breakdowns of the match end stretched over 21:9 screens; member names touched when cut; "takes the overall lead by 480" left the number alone on a line. Also: `en.ts` is back to LF line endings, the length of an agenda item and who won by score are shared helpers, the speaker icon is one template.

## M9 · Visual effects

- [ ] 9.1 Heat calculation (TypeScript, unit tested).
- [ ] 9.2 Renderer: WebGPU with WebGL 2 fallback, back and front canvases, particles driven by score events and heat, burning avatars, spy fog.
- [ ] 9.3 Quality setting and particle budget, 2D fallback.

## M10 · Admin pages

- [ ] 10.1 Games and events page (lock / unlock, first-run PIN, remove / restore, start event, archive, language toggle).
- [ ] 10.2 Game editor (rules, streak, limits).
- [ ] 10.3 Event template editor and manage started event (PIN resets).

## M11 · Desktop host

- [ ] 11.1 WinUI 3 app hosting the server, tray icon and menu.
- [ ] 11.2 Settings window (status, language, port, certificate export, admin PIN reset, export / import, about).
- [ ] 11.3 MSIX package with the firewall rule.

## M12 · Workflow testing

- [ ] 12.1 Playwright: a complete event with the big screen, two team phones and the referee phone in separate browser contexts (create teams, approve, play matches with claims, a tie with overtime, an abandoned match, breaks, finish, reveal).
- [ ] 12.2 Manual test checklist (below), run on real phones against the desktop app.

### Manual test checklist

- [ ] First run: admin PIN, create a game with every rule type, create a template, start an event.
- [ ] Two phones join by QR code, create teams with photos, the referee sets the PIN and approves the teams.
- [ ] Hot seat match: rounds, spies, gong and ticking, breaks queued to the round end.
- [ ] Claims: approve, reject, undo, first team bonus moving after a rejection.
- [ ] Time changes, ending early, undo, resume, certification with adjustments.
- [ ] Tie at time up, overtime, draw; abandoned match and replay.
- [ ] Agenda edits during the event, start at schedule, Starting soon.
- [ ] Wi-Fi off on a phone (reconnecting), second phone signing in (signed out).
- [ ] Finish, reveal, results reopened from the admin page, archive.
- [ ] Language switching on every page, big screen on 16:9, 21:9 and 4:3.
- [ ] Desktop: tray, port change, certificate export, export / import, admin PIN reset.

## Decisions

Open points decided during the implementation (sensible defaults, change them if needed).

- **M2 · Data folder:** configured with `Storage:DataFolder` (command line `--Storage:DataFolder=<path>`, `appsettings.json` or the environment variable `Storage__DataFolder`), by default `%LOCALAPPDATA%\Gameboard\data`.
- **M2 · Default port:** `settings.json` starts with port 7100 (the HTTPS port of the development profile). The host binds it from M3 / M11 on.
- **M2 · Import while stopped:** `DataStore.ImportAsync` replaces the data folder while no store uses it, and the store is loaded again afterwards. The design restarts the website on import anyway, so live writes never race with the folder swap. An invalid zip (unknown or unsafe paths, duplicate entries, no `settings.json`, a document which does not load) changes nothing.
- **M2 · Damaged files:** a data file which cannot be read stops the start with an error naming the file, nothing is dropped silently. Files which are not part of the layout (e.g. notes put there by hand) are ignored and not exported. A UTF-8 byte order mark (Notepad) is accepted.
- **M2 · Archived events are frozen:** no teams, members (so no photos), reveal or time based transitions after archiving, also for events archived before they started. If archiving stops between saving the event and deleting its photos, the photos are deleted on the next start, and exports leave them out in any case.
- **M2 · No hard deletes:** documents are removed with `IsActive` only, so the store has no delete for them; import is the only way data disappears.
- **M2 · Retries:** a file held by another process is retried 20 times, 250 ms apart (about 5 seconds), as scanners and backup tools may hold a new file for seconds. The event's lock is held meanwhile.
- **M2 · One Gameboard per data folder:** a store locks its folder with `data.lock` next to it; a second instance waits for the retries, then stops with `DataFolderInUseException`. Import takes the same lock, so the website must be stopped (its store disposed) first.
- **M2 · Import limits:** at most 64 MB per file and 1 GB in all (uncompressed sizes, checked before anything is written); photos and documents are far smaller. Certificate files are limited to `.pfx`, `.cer`, `.crt`, `.pem` and `.key`.
- **M2 · Validation on load:** documents are checked for JSON syntax, ids and null where the model does not allow it. Domain rules (`Game.Validate`, `EventTemplate.Validate`) are not run on load: they apply to commands, and a draft saved by a later module (e.g. a template without matches yet) must not stop the server from starting.
- **M2 · Archived events:** besides the time based transitions, revealing the winner and reordering members are refused after archiving (`event.archived`); member order also cannot change once the event is finished.
- **M3 · PIN rules:** 6 to 12 digits (0-9 only). After 5 wrong PINs in a row, signing in to the same team, referee or admin is locked for 1 minute, whichever phone tries (an attacker could otherwise switch phones); the count starts again afterwards. Counts are kept in memory, a restart clears them. Setting a PIN (first run, after a reset) has no attempt limit, as anyone may do it then by design.
- **M3 · Session tokens:** HMAC-SHA256 signed tokens (session key in `settings.json`, exported with the data), no expiry: phones must stay signed in for the whole event, and the session check (current session id, admin PIN stamp) revokes them. "Lock" on the admin page only forgets the token in the browser.
- **M3 · Device id:** sign in requests may carry a `deviceId` (a random id kept in the phone's local storage), which becomes the session id. The same phone signing in again (double tap, retry after a lost answer, second tab) keeps its session; another phone still signs it out. Without it every sign in starts a new session.
- **M3 · Session errors:** `401 session.required` (no token), `session.invalid` (not signed by this server), `session.revoked` ("Signed in on another phone"), `session.ended` (PIN reset, team or event removed, admin PIN reset: sign in from the start), `403 session.forbidden` (another role or event). `DomainException` codes ending in `.notFound` are `404`, the others `400`.
- **M3 · HTTPS only:** the website listens on the port of `settings.json` (default 7100) with HTTPS only, on every address; the launch profile no longer sets addresses. The root is valid for 20 years and recreated only when it expired; the server certificate (397 days, RSA 2048) is created when the first connection comes in, for `localhost`, the machine name, the full host name, `<host>.local`, the host name with each DNS suffix and the addresses the machine has at that moment; a connection on an address it does not cover (gained later) makes a new one, so no restart is needed. The names of other certificates are only covered when the phone sends the address of this machine. A damaged `root.pfx` stops the start with its name rather than being replaced, as the phones trust it.
- **M3 · Links use IP addresses:** the addresses shown in the settings window and in the QR codes (M8, M10, M11) use an IP address of the machine: phones often cannot resolve the bare machine name, and `.local` (mDNS) may be blocked on event Wi-Fi. The certificate covers the names anyway, for browsers that can use them.
- **M3 · Busy PIN checks:** when the attempt limit is only reached because other attempts are still being checked (several phones signing in at once), the sign in gets `429 pin.busy` with `Retry-After: 1`, not the one minute lockout (`pin.locked`), as those attempts may well be right.
- **M3 · Setting a PIN twice:** the phone holding the session (same `deviceId`) may set the same PIN again (double tap, retry after a lost answer) and gets its session back; anyone else gets `pin.alreadySet`. The admin page has no device id and signs in with the same PIN on `pin.alreadySet`.
- **M3 · Shared lockout kept:** the lockout is per team, referee and admin, not per device or IP address, so a phone sending 5 wrong PINs a minute can keep a seat locked (phones already signed in are not affected). Keying it by device would let an attacker switch devices, and by IP address does not help on a shared Wi-Fi with NAT. The organizer's way out is a PIN reset, which also clears the lockout: per team and referee on the admin page, and "Reset admin PIN" in the desktop app for the admin.
- **M3 · Bad requests:** a request body which cannot be read gives a problem with the code `request.invalid` (`400`, or `415` for another content type than JSON) in every environment.
- **M3 · Commands on copies:** `EventService.UpdateAsync` runs every command on a copy of the event under the event's lock, and writes it only if it changed. M4 adds `Advance(now)` and the push of the changes.
- **M4 · Request ids in memory:** the answers to `X-Request-Id` requests are kept for the last 200 requests per event, in memory: a restart forgets them (the phones' entries stay idempotent through their entry ids). An id is scoped to its endpoint, so a client reusing one by mistake cannot get the answer of another command.
- **M4 · Full snapshots:** every update is the complete view of the role, not a diff, and a connection that falls behind gets only the latest one. Views are small (a few kB), and a phone which missed anything is right again with the next message.
- **M4 · Totals before the reveal:** once the event is finished, the screen and team views leave out the event totals and the winners until the referee reveals them (matches won stay visible); the referee and admin views have them.
- **M4 · Member photos:** JPEG only, at most 1 MB as sent (the phone crops and compresses), base64 inside the member draft so a draft is one request. Each new photo gets a new id and file name; replaced and removed photos are deleted.
- **M4 · Template start:** "Start event" plans the event for today at the template's start time in the local time zone of the server machine; the organizer can change it in the details.
- **M4 · Library reads are anonymous:** the games and events page is read only until it is unlocked, so the library and event summaries are readable without a session; changing anything and the admin view of an event need the admin session.
- **M4 · Admin connections:** a live admin connection's session is checked when it joins and whenever its event changes, so after an admin PIN reset it is dropped with the next change of that event (its commands are refused at once).
- **M4 · Rules are never deleted:** a new version of a game must keep every rule (`rule.deleted`); rules are deactivated instead, so played matches keep their breakdowns. The same check applies when the referee changes the game of an agenda item.
- **M4 · Team colors:** `#RRGGBB` only (`team.colorInvalid`), as the screen derives its glow and contrast colors from them.
- **M4 · Time up is the server's:** the referee ends a match with the reason `referee` (the default) or `allFinished`; `timeUp` is only set by the time running out (`request.invalid` otherwise).
- **M4 · Scoring names its match:** the team phone's scoring commands are under `/team/matches/{match}`, the agenda item it scored in (from its view). A command for a match which is over gets `score.matchOver` and the phone drops it (or shows it as not counted); an entry id already counted in any match is ignored. An unknown match id is `agenda.notFound`.
- **M4 · Refusals are replayed:** a command with an `X-Request-Id` which was refused (`DomainException`) is refused again when it is retried, even if it would work now (a tap made during a pause must not count after it). A failed save is not remembered.
- **M4 · Equal versions:** of two views with the same `version` the client keeps the one with the later `serverTime` (a phase changed by time alone is published with the same revision).
- **M4 · Limits:** names at most 40 characters, a change of time at most an hour, a break at most 4 hours, 2 teams per template (the two panel scoreboard). A team saves at least one member, and the first match needs a member who plays in every team.
- **M4 · Event cards before the reveal:** `GET /api/admin/events` is anonymous, so between the finish and the reveal it leaves the totals out unless the request has the admin session.
- **M5 · Angular 21:** the plan named Angular 22, which needs Node 24.15 or later; the machine has Node 24.14.1, and upgrading it needs administrator rights (`winget upgrade OpenJS.NodeJS.24`). The app uses Angular 21.2 with the same features (standalone, signals, zoneless, Vitest); after the Node upgrade, `npx ng update @angular/core@22 @angular/cli@22` in `web/` moves it to 22.
- **M5 · First versions of the screens:** the big screen shows the event, its teams with members and the agenda; the team and referee pages show the event, the team or referee signed in on this phone (with a session stored by a later sign in page) and the popups; the admin page lists the events with links to their scoreboard, team and referee pages. M6 to M10 replace them.
- **M5 · UI kit page:** `/kit` shows the shared phone controls (sliders, the confirmation sheet with a failing action, numbers in both languages, the PIN keypad), so they can be tried on the event phones before the event; it does not touch any event. The admin page links to it.
- **M5 · Client settings:** `GET /api/client-settings` (anonymous) gives the web app the default language of the settings; it is read once when a page loads, with a 3 s limit (English if the server does not answer in time). A device which picked a language keeps it.
- **M5 · Reconnects:** the web app reconnects itself (1, 2, 4, 8, then every 10 s, at once when the phone is back online or unlocked) instead of SignalR's automatic reconnect, which gives up after four tries. The server sends a keep alive every 5 s and drops a client silent for 15 s; the client gives up after 12 s without a message, so a phone that left the Wi-Fi shows "Reconnecting…" within about 12 s (at once when the browser knows it is offline).
- **M5 · Command retries:** commands without an answer are sent again with the same `X-Request-Id` after 0.5, 1, 2, 4 and 8 s (about 15 s), then the error says the device has no connection. The modules with offline queues (team scoring, M6) build on it.
- **M5 · Web root:** the server serves the app from the `Web:Root` folder (relative to the content root; missing or empty: `wwwroot`, where `dotnet publish` puts the build through the `PublishWebApp` target, which runs `npm ci` when needed and `npm run build`; `-p:SkipWebBuild=true` uses an existing build). Only the app's own first segments (`admin`, `screen`, `team`, `referee`, `kit`) load `index.html` with `200`; other addresses opened in a browser get it with `404` (see "Mistyped addresses"), while API calls and files stay `404` problems, so a wrong API call is never answered with HTML.
- **M5 · Request timeouts:** one attempt of a request waits 5 s for its answer (the server answers in well under a second, a briefly locked file takes up to 5 s and its retry with the same request id gets the same answer), and no attempt starts after 16 s, so a hanging connection fails as offline after about 16 s like one the browser reports as broken. A reconnect attempt (connect and join) counts as failed after 12 s.
- **M5 · Removed events:** pages of a removed event keep the "Event not found" popup and look for it again every 10 s (and on "Try again", online, visible), so an event restored by the organizer comes back on every screen and phone without a reload. Joining a removed event gives `event.notFound` for every role (as the pushed updates do), not the `session.ended` its commands get, so the phones' sessions come back with it.
- **M5 · Team name after a reload:** the team phone remembers the name of its team (`gameboard.session.team.{event}.name`, from its views; the sign in page of M6 stores it too), so "Signed in on another phone" names the team when a reloaded or restored tab gets `session.revoked` before any view. A phone which never saw its team gets the text without the name.
- **M5 · Mistyped addresses:** a `GET` or `HEAD` without an endpoint or file, outside `/api` and `/hubs`, without a file extension and accepting `text/html` (a browser opening an address) gets `index.html` with `404`, so the app shows "Page not found"; API calls and files keep their `404` problems.
- **M5 · Screens that fail to load:** when the code of a screen cannot be loaded during a navigation inside the app (offline, or an update renamed the files), the address is loaded as a page (`location.assign`), which shows the browser's offline page or the new build; not on the first navigation of a page, which would loop.
- **M5 · Slide threshold:** a slide counts when the knob is let go at 90 % of the way or more; the knob does not snap on its own before it is let go, so a finger can still pull back.
- **M5 · End to end browser:** the Playwright tests run in the installed Microsoft Edge (`channel: 'msedge'`), so no browser download is needed; phones are Chromium touch emulations at the iPhone 13 size (390 × 844) and 360 × 740, with touch drags sent as real touch events through CDP. Safari on real iPhones is part of the manual checklist.
- **M6 · Event version header:** command answers (`204`) carry the event's revision in `X-Event-Version`, so the team phone knows which pushed view shows its command: a score tap stays counted on screen until that view arrives (no flicker between the answer and the view), and a save waits for it (at most 3 s) before the screen moves on. A replayed request id answers with the current revision, whose view already has it.
- **M6 · Offline score queue:** the taps of the scoring screen are counted on screen at once and kept in local storage (`gameboard.team.queue.{event}`) until the server has them; they are sent in order with their own request ids, retried after 5 s, when the phone is online again or after a reload. A refused tap (match over, limit reached meanwhile, scoring paused) is dropped and counted in a notice at the top of every team screen ("2 entries not counted: … If something is missing, tell the referee.", until OK), as a match which ended replaces the scoring screen with the waiting screen. The score line counts the waiting taps in, as the rows do. When the session ends (another phone took the team), the queue stops and the popup says how many taps were not sent; "Sign in again" forgets them. Accepted edge case: a tap whose answer was lost and which cannot be sent again yet stays counted on screen until it gets through, so the screen may show one too many for a moment; the server counts it once.
- **M6 · Photos:** cropped on the phone into a circle and sent as a 512 × 512 JPEG at quality 0.85 (about 30 to 80 kB, well under the server's 1 MB). A photo is only sent and kept with the member's consent; switching the consent off removes it at the next save. Picking a photo does not tick the consent: the person in it ticks it (the scoreboard preview shows the photo only then), as pre-ticked consent is weak (GDPR).
- **M6 · Continue step:** after creating a team or signing in, the phone says so and waits for "Continue to the team controller", so the PIN or the new team is confirmed before the screen changes on its own; the edit screen closes with "Done".
- **M6 · PIN in the team setup:** one PIN field (digits, 6 to 12), as in the mockup, not the keypad with a second entry; the sign in screen uses the keypad.
- **M6 · Hot seat order:** dragged with `@angular/cdk` drag and drop (the handle also takes the arrow keys) whenever no match is running (the server refuses it during a match, as design.md says); once registration closed (the first match started) the members also get on / off switches, and the hint above the list says "Switch off members who left" (also during a match), so there is no separate "order locked" text.
- **M6 · Sub-screens are routes:** sign in, setup, edit and the member editor are routes under `/team/:event`, so the phone's back button leaves them; a guard sends a phone that is signed in (or not) to the start screen, which follows the event on its own (team list, scoring, waiting). The member editor works on the draft, which is only sent with the slide of the team form.
- **M6 · Objective double taps:** taps on the same objective less than 700 ms apart are one tap, as the second would take the report back at once; + and − count every tap (the queue keeps them in order, limits are checked on screen and by the server).
- **M6 · Rival in the scoring screen:** a match always has the two teams of the event, so the scoring screen names the other team (spies, free play) without a case for a match without a rival.
- **M6 · Narrow phones:** below 400 px the "Team" button of the scoring screen shows only its icon (with its label for screen readers), and below 380 px the team name is smaller, so a name like "Team Orange" and the match clock fit on 390 px and 360 px phones.
- **M6 · Drafts on the device:** the team setup and the edit draft are kept in local storage per event (`gameboard.team.draft.{event}`, photos included: about 30 to 80 kB each), so a reload, the camera app (mobile browsers often reload the tab after it), the back button or a closed tab lose nothing. Cancel on the team setup asks with a slide before it discards one; the edit screen's back arrow keeps the draft (it is still there when Team is opened again). The edit draft belongs to the session it was made in, so after "Sign in again" (another phone may have changed the team meanwhile, or it is another team) it is gone. The member editor's back arrow (and the back button) is its Cancel: a member is only added with "Add to team".
- **M6 · Draft made before the first match:** once the first match started, names, photos and removed members of an unsaved draft go back to the saved team (they cannot change any more), so the rest of it (new members, switches, order) can still be saved instead of every save failing.
- **M6 · Player switched off during the round:** the hot seat card says "Someone takes over" and that player points go to the team until the next round (the view has no player until then).
- **M6 · Spy swap and round countdowns** stand still during a break in the match, like the match clock (the server gives them as wall clock times, which a break pushes back).
- **M6 · PIN lockout:** after too many wrong PINs the sign in screen counts the lockout down and the keypad waits until it is over.
- **M6 · Sign in again** opens the PIN entry of the team the phone had (its id is remembered with its name), the team list when the phone never saw it.
- **M6 · Texts which differ from the mockups:** "Switched off" instead of "Disabled" (the same words as the switches and hints), "Members without a photo get their initial" instead of "a placeholder" (what the avatar shows), the bonus row of the report is "{rule} · first team" (the mockup's "First to the summit" is a hand written name for one rule), and the lost event says "missed the title by N points" ("by only 1 point" for one), as "only" does not fit a large gap. The HU objective button is "Jelentem" (an action) instead of "Teljesítve" (which reads as a state). The event score card of the waiting screens puts the team names above the scores, as full team names do not fit next to them on a phone (the mockup uses short names).
- **M6 · Referee in the end to end tests:** until the referee controller exists (M7), `e2e/support/server.ts` drives the referee through the API (`Referee`: PIN, then commands with request ids), and the old placeholder team page is gone; `ControllerPage` now only serves the referee route until M7 replaces it.
- **M7 · Screens:** the referee page follows the event like the team page: event control whenever no match runs (also for an ended match, which shows the reported score with "Certify results", "Resume match" and "Abandon match…"), the live match while one runs or pauses; certification and the agenda editor are routes (`/certify`, `/agenda`), so the back button leaves them. "End match" opens the certification once the match stopped.
- **M7 · Slides and taps:** commands that change the game (start, time and break changes, end, abandon, resume with time, finish, reveal, removing a team, start at schedule) ask with a slide on the confirmation sheet, which keeps one request id over its retries; commands which are easy to take back are taps, run once per tap (a second tap while one is sent does nothing): approving a team and withdrawing it, "Cancel schedule", "Cancel break", "Keep playing", "Resume match" after an ended by mistake, "Undo" of a decision. A refused tap says why in a notice over every screen until OK.
- **M7 · Breaks in a match** start with 5 minutes (queued until the round ends in hot seat games) and change by −1 / +1 / +5 minutes like the break between matches; "End break now" takes an hour off, which the server limits to now. The time of a running match changes by −5 / +5 / +10 / +15 minutes.
- **M7 · Resuming:** a match ended by mistake resumes at once ("Resume match"); one whose time ran out offers +2 / +5 / +10 minutes, and a tie +2 / +5 minutes of overtime (or "Accept the draw · certify").
- **M7 · Claims in match time:** the referee view's claims carry `matchSeconds` (when the team reported it, in match time), shown as "at 5:00 match time" like the mockup, and the team reports show an approved objective at the same match time ("Done · 5:00", `claimMatchSeconds` of the breakdown); the oldest claim is decided first with a slide right (approve) or left (reject), the others wait below it, and the last decision can be undone.
- **M7 · Texts which differ from the mockups:** "All teams finished" says how much time is left instead of naming the last team to finish (the view has no finishing order), and the break card says "10:00 break · ends at 18:30".
- **M7 · Drafts on the device:** the certification's corrections (`gameboard.referee.certify.{event}`, for the match they were made for) and the agenda editor's draft (`gameboard.referee.agenda.{event}`) are kept in local storage until saved, so a reload loses nothing.
- **M7 · Agenda draft as wishes:** the editor keeps what the referee wants (order, removed items, break lengths, added items, which played matches count) rather than the steps, and works out the steps against the agenda as it is when saved: the event may go on meanwhile (a match starts, a break ends, another phone saved), what no longer applies drops out, and a draft whose items are already on the agenda (a lost answer) has nothing left to save. A replay goes first of the upcoming items and an added match or break last (where the server puts them); "+ Add break" adds 10 minutes; the − / + of a break move 5 minutes within 5 minutes and 4 hours; an abandoned match can be replayed but not excluded (it counts for nobody anyway); a match is replayed once per draft. The totals before and after show when excluding or restoring changes them. The editor closes once the event is finished or archived.
- **M7 · Sign out** only forgets the referee session on this phone; the referee signs in again with the PIN (another phone signing in signs this one out anyway).
- **M7 · Finishing early:** with no match left, a running break has to end (−1 min, or its time) before "Finish event" shows, as the event control shows the break until then.
- **M7 · Shared code:** the team and referee pages share `PhoneContext` (the event connection and session of a phone page), `sessionGuard`, `PinEntry` (the PIN screens' state) and `event-texts` (moved to `shared/`); `StoredValue` keeps a JSON value in device storage, `BottomSheet` is the sheet of choices, `core/api/library.ts` reads the game library's TimeSpan texts. The placeholder `ControllerPage` is gone.
- **M7 · A schedule which passed:** "Start at HH:MM" for a time which has passed (the break ended, the planned start of the first match is over) starts the match now, with its full time; started at the time which passed, the teams would have lost that much playing time. A match set to start at schedule beforehand still starts at its exact time when the server applies it a moment late.
- **M7 · A cancelled report:** a team's latest report of an objective counts as its claim; once the team cancels it there is no claim, also when an earlier report was rejected (the phone used to show that rejection again).
- **M7 · Score line on phones:** names and scores stay on one row like the mockup: the scores get smaller on phones, a name which still does not fit ends with "…" (the full name as its tooltip), and next to scores of four digits the names wrap between their words instead ("Team …" would not say which team).
- **M8 · Match end into the break:** the result of a certified or abandoned match stays on the big screen for a minute (`matchEndSeconds`) after the certification, although the break (or "Starting soon") starts at once on the server; after the last match it stays until the event is finished.
- **M8 · Site address:** the QR codes link to `GET /api/site-address`: the host of the page when it was opened at a network address, otherwise the laptop's first LAN IPv4 address (networks with a gateway first, no loopback or link-local addresses) with the website's port; asked again every 30 s, as the laptop may join the event Wi-Fi after the screen opened. The code holds the whole link, the text under it shows `host/team/…` (the event id would not fit and nobody types it).
- **M8 · Event start:** a free slot ("Waiting for a team to join…") stands for each team the event still has room for; from seven members on the members get smaller (80 %, 65 % from 17) so two teams still fit; the agenda shows the game mode without the round length ("Hot seat · spies").
- **M8 · Texts which differ from the mockups:** "Switched off" instead of "Disabled" (as on the phones), HU "Köv. játékos" / "Köv. kém" for the next player and spy tags (the full words do not fit under an avatar), the first team bonus is a row of its own "{rule} · first team" (as on the phones) and an objective a team reported but the referee did not decide yet reads "Claimed" (it does not count yet).
- **M8 · Standings in a break in the match** use the totals before the paused match, which has no result yet. The results' match cards show the abandoned matches (with "—" and "Abandoned") and leave out the excluded ones; "N matches" counts the cards.
- **M8 · Sound:** the gong (a few inharmonic partials at 110 Hz, about 4 s) and the clock ticks (each of the last 10 seconds of a round, louder towards the switch) are synthesized with Web Audio, no files to load. Browsers keep the audio suspended until the page gets a tap or a key, so the page asks for one: over the scoreboard of a hot seat round (where it matters), as a small corner button on the other screens while a hot seat match is still to come, never when no hot seat match is ahead; any tap, click or key on the page enables the sound. Cues are not queued while the sound is blocked (a late gong would be confusing).
- **M8 · Left to M9:** the burning avatars, flames, embers and spy fog of the mockups are drawn by the effects renderer; the screens leave room for them.
- **M8 · Large teams and long breakdowns:** the scoreboard shares the height of its panels between the breakdown and the members: the rows get smaller for many rules (from 8 and 11 rows), smaller still when the members of the larger team would not fit below them, then the members get smaller (80 %, 65 %, at least 50 %), worked out from the window's size (`member-fit.ts`), so 4:3 screens keep larger members. The results size their rosters the same way below the hero and the match cards (six cards fit a row, smaller from six on, more go on two rows). Up to about 20 members per team and 12 breakdown rows fit a 16:9 screen; beyond that the last rows of the breakdown are cut rather than drawn over the members. Names are cut with "…" at the width of their member. Long team names keep the headlines ("… wins the event!") on one line with a smaller font.
- **M8 · Mirrored members:** Team Blue's members on the scoreboard keep the hot seat order from left to right at the right edge of its panel (as in the mockup), also when they wrap; the results' rosters and the stars of the match stay mirrored like their mockups.
- **M8 · Break after the last match:** once it ended, the big screen says the final results come next ("Final results" up next) instead of showing the result of the last match again; the match end shows the break which started with the certification as "Break · until 18:30", and an abandoned match as "Match 3 of 4 abandoned".
- **M8 · Sound button:** "Tap to enable sound" on the screens other than the hot seat scoreboard is a small pill in the bottom right corner, in the bottom margin every screen keeps below its content, so it never covers a star, a name or the agenda. A finger lifted anywhere on a touch screen enables the sound too (a touch only lets a page start audio when it ends).
- **M8 · QR codes:** drawn as SVG paths with `qrcode-generator` (MIT, no dependencies), medium error correction, so they stay sharp at any scale of the HUD.
