# Gameboard Design

## Architecture

Gameboard is a scoreboard and score tracking system for a two team competition (in this case a workplace team building event). It is implemented as an Asp.net core web app, and has various interfaces, each implemented as a web interface served from the same service.

- Dashboard / scoreboard: the main screen, usually displayed on a large display visible to all game participants and spectators. It shows the current score, the available time. It is also used for setting up the games and event templates during maintenance.

- Referee control: usually operated using a phone, but might also be operated on tablets or PC, it allows to orchestrate a started event, certify its score, and control the game event overall.

- Team control: usually operated using a phone of tablet. Used to set up teams, but also to track points by teams. The points are certified by the referee later.

The data should persist automatically even if the service is restarted progress should not be lost. The data should be exportable and importable in a human and machine readable format (e.g. a zip of json and media files), and transferable between machines this way. The data is stored in a robust and reliable, but simple to deploy way: JSON files in the data folder (one per game, template and event, plus settings and a photos folder), written safely: the new version goes to `x.new.json`, then `x.json` is renamed to `x.old.json`, `x.new.json` to `x.json`, and `x.old.json` is deleted. On start, a write interrupted at any step is recovered (a partial `.new` is dropped, an interrupted swap is finished), so a crash or power loss never loses the last complete version. Export is a zip of this folder.

Live updates will use WebSocket connections, SignalR might also be used.
Web UI built using angular. The scoreboard should use also custom effects to achieve a cool look.

The application will be used on Windows, for simplicity using MSIX based packaging for the web server for easy deployment is recommended. As the app will work as a headless background process it should have a small icon on the tray from which basic settings can be configured, including:

- Menu option to open the scoreboard website

- Menu option to open a WinUI 3 settings dialog, which can:
  - Set the port of the website
  - Export HTTPS certificate
  - Export and import all data (games, events, settings, media, certificates) as zip files
  - Reset admin pin

- Quit

The tray menu shows the app name and the port it runs on, then "Open scoreboard", "Settings" and "Quit". The settings window follows the Windows 11 look (Mica, settings cards):

- A status card at the top: running, the website address (with "Copy address" and "Open scoreboard"), the number of connected devices and the running event.
- General: language (English / Magyar), the default for the settings window, the scoreboard and phones (see Languages).
- Website: port (number box with Apply). Changing it shows a warning: the website restarts, and the QR codes change, so signed in phones must scan them again.
- Security: HTTPS certificate (self-signed, validity, "Export certificate…" to install it on the event phones), admin PIN ("Reset admin PIN…" with a confirmation dialog; the games and events page then asks for a new PIN, team and referee PINs are not affected).
- Data: "Export…" (zip of games, events, settings, photos and certificate, an info bar confirms where it was saved), "Import…" (confirmation dialog: replaces everything, phones must trust the imported certificate, the website restarts; a checkbox, on by default, exports the current data first as a backup), and the data folder with "Open folder".
- About: version, and a note that closing the window keeps the app running in the tray.

The app is started manually from start menu. Firewall rule set in MSIX. Use HTTPS, generate a long time self-signed cert (generated on first start, included in export and import data) to sign the cert created on startup (see [warpr](https://github.com/axodox/warpr)).

## Requirements specification

### Games and matches

A competition event consists of one or more matches, where the teams can earn points for achieving various objectives. The matches might be realized in various games, there might be multiple matches of the same game, or there might be matches in different games.

The list of matches and games might be predefined, but the referee can also adjust the list at runtime. Including disabling matches already completed, which removes them from the total score. This is non-destructive, accidentally disabled elements can be added back. All actions which could alter the scoring have confirmation screens.

Each match has a predefined amount of time allocated. The referee might extend (or sometimes shorten) the preallocated time with predefined amounts (e.g. +5, +10, +15 minutes). A match ends when the time runs out, or earlier when the referee ends it:

- When every team has an approved game-ending objective (see "Finishing the game" under Scoring), the referee is prompted "All teams finished · End the match now?" with "End match" and "Keep playing". The match does not end on its own in this case.
- A timeout needs no confirmation, except when the match scores are tied: then the match time stops, team scoring is locked, and the referee either adds overtime (+2 or +5 min: the clock and team scoring resume and the big screen shows "Overtime"; if it is still a tie when it runs out, the referee decides again), or accepts the draw and certifies.
- A certified draw gives the match win to neither team, both teams keep their points.
- An ended but not yet certified match can be abandoned (e.g. the game crashed, or the rules were misunderstood): its scores count for neither team, it is kept in the history as abandoned, the big screen shows "Match abandoned", and the next break starts.
- A played match can be replayed from the agenda: a copy is inserted after the current item and the original result is excluded. Nothing is permanently deleted or lost.

Besides matches the agenda can also contain breaks, breaks can also have a predefined length. No points are earned during breaks, but the total scores can be seen.

### Teams

In the events there is at least two teams, and indeed in the MVP it is enough to support two teams in total, and UI design could specifically be optimized for two teams. However internally it would be good to support more than two teams for future expansion.

Teams can register their players at the start of the event, adding the players manually. Before the first match the referee approves each team, starting the first match closes team registration (see referee controls).

### Scoring

In each game there can be different objectives which can be scored, these can be defined per game. Not all games feature all of these.

- Finishing a game objective: achieving an objective gives a large sum of points. These objectives can be only achieved once per match.
- Finishing the game: same as above, but signals the end of the game. Some games might not have such rule, and always finish by a predefined amount of time.
- Time to completion of a game objective: the first team to reach the objective gets a point bonus. The bonus is derived from the earliest referee-approved log entry of the objective, so if the first claim is rejected, the bonus automatically goes to the next team.
- Positive actions: each instance of a positive action earns a specified number of points, there can be more than one such action, and they can be completed any number of times. There might be a limit set how many times points may be granted by such actions.
- Streaks: streak points are earned by achieving a specific positive action a number of times within a time period (in match time: breaks in the match do not count). Streaks are not reported by the teams, they are counted automatically from the score log of the action, as if the entries removed with the minus button had never been there (so a streak shows up, and disappears again when its action is removed shortly after). Each action belongs to one streak at most, the highest it can: starting from the earliest action which is not in a streak yet, the streak rules of the action are tried from the largest count down, and the first one whose count of consecutive actions fits within its window takes them; when none fits, the next action is tried. E.g. with a double, a triple and a quad kill, 4 kills within the window are one quad kill, 6 are a quad and a double. A streak counts for the member who logged its first action (per member scores, hot seat). The referee does not correct streaks: a correction of their action at the certification takes off its latest entries (like the minus button) and the streaks follow, actions added by the referee have no time and form no streak.
- Negative actions: same as positive, but subtract points.

The scoreboard must display the scores of each team during the game, this include:

- The total score, and break down
- The achievement of game objectives
- Number of positive actions
- Number of penalty actions

### Hot seat play

Games might be declared as hot-seat. In this case only a single person can play the game at a time. To ensure participation, in hot-seat mode players are placed in a queue - the teams can set the order. Then each player plays for one configurable interval, e.g. one minute, then need to switch places with the next player in the queue. The scoreboard and team controller shows who is next. Also per player scores can be displayed on scoreboard.

### Score tracking

Score tracking is usually done by a assistant referee for each team (who then also adjusts the team registration), monitoring their play. However in case of not enough people tracking can be done by a member of the team.

The games will be mostly video games, where the game also tracks the score (e.g. the count of each scorable event), but since they are different games we do not have direct integration. As such while teams can misreport results, they cannot falsify the actual score, which will be validated by the referee after each match. Per member scores could be falsified, but they do not affect team results.

### Spies

> This applies to games where the teams work independently from each other, and cannot see the solution done by the other team. E.g. playing two instances of the same single player video game. In these games there might be a high number of tactics applied to get ahead, the spy mechanic is a balancer, so one team cannot get very far ahead by a good idea, as the other team can copy them after a delay.

In this setup a member of each team is selected as spy, who goes over to the other team and can look at their screen. A spy can always walk back to their team to tell them what they have seen. Spies are swapped at intervals, and the spy role goes in reverse member order (last member first).

Without hot seat, spies are swapped every `SpySwapInterval`.

With hot seat, spy swaps are synced to hot seat rounds. A spy stays for one full cycle of the remaining members:

- The next player is the next member in member order, skipping the current spy and disabled members.
- When the player order wraps around past the end, the spy's turn is over: the spy role moves to the previous member in member order (reverse order), and play restarts with the first eligible member.

Examples (members A, B, C in member order):

- 1 member: there is no spy role, the single player can look at the other team's screen while playing.
- 2 members: A plays, B spies; then B plays, A spies; and so on.
- 3 members: C spies while A, then B plays; then B spies while A, then C plays; then A spies while B, then C plays; then it starts over.

The 3 member rotation with the status tags shown on the scoreboard (current role, and role in the next round, see Scoreboard):

| Round | Player | Spy | A | B | C |
|---|---|---|---|---|---|
| 1 | A | C | Playing | Next player | Spying |
| 2 | B | C | Next player | Playing → spy | Spying |
| 3 | A | B | Playing | Spying | Next player |
| 4 | C | B | Next spy | Spying → play | Playing |
| 5 | B | A | Spying | Playing | Next player |
| 6 | C | A | Spying → play | – | Playing → spy |

After round 6 the rotation starts over with round 1.

This way every member plays and spies equally. Members added during a match are appended to the end of the member order, disabled members are skipped as if the team was smaller. The current spy, the current player and the member order are enough to calculate who comes next.

### Finish

When no more matches are scheduled (all played and certified) the referee can declare the event finished. Once the event is finished, the winning team and final score can be displayed and awards can be given out:

- Finishing (slide to confirm on the referee's event control screen) locks all scores, and switches the big screen to the final results with the event totals hidden ("And the winner is…"), showing the match by match results (score and winner of each match) and the number of matches won.
- The referee then reveals the winner (slide to confirm, e.g. at the award ceremony): the big screen shows the event totals, the winning team with a trophy, and the winning team's avatars burning, with the particle effects on the winner's side.
- The event is won by the higher event total (the sum of the certified scores of the active matches). Matches won are shown for information only. If the totals are equal, both teams share the win: the big screen shows "It's a tie! Both teams win", and both sides burn.
- The team phones follow along: "And the winner is…" with the matches won, then the result once revealed.
- Per member scores are not summed up over the event, the final screen shows the team rosters only.
- Finished events can be opened from the games and events page to show the results again.

### Data structure

This is a possible data model (small adjustments are likely needed):

- Games
  - Game
    - Id
    - IsActive (becomes false when deleted, so references cannot break)
    - Name
    - Description
    - Icon
    - ScoringRules
      - ScoringRule (can have derived classes with more members for a specific type)
        - Id
        - IsActive (becomes false when deleted, so references cannot break)
        - IsPerMember (this can count toward best player score, some rules are too large to consider only the player who is playing while they are earned)
        - Name
        - Description
        - Icon
        - Points
        - Type (Objective, Finish, Positive, Negative, Streak)
        - FirstTeamBonus? (objectives: extra points for the first team with an approved claim)
        - Limit? (positive / negative actions: the most instances that grant points, the team's + button is disabled once reached)
        - Streak? (streak rules only, counted automatically from the log of the base action, see Scoring)
          - BaseRuleId (one of the game's positive actions)
          - Count
          - WindowSeconds
    - MatchLength
    - HotSeatInterval (in seconds, if 0 it is not a hot seat game)
    - SpySwapInterval (in seconds, if 0, no spy mechanic; in hot-seat games it only acts as an on / off flag, as spy swaps are synced to hot seat rounds, see Spies)

- EventTemplate
  - Id
  - IsActive
  - Name
  - Description
  - PlannedStartTime (time of day, the agenda times are computed from it)
  - MaxTeams (defaults to 2)
  - Agenda
    - AgendaItem can be:
      - GameMatch:
        - Id
        - IsActive
        - Game (copied from template so editing that cannot affect it, it can be edited only until the match has not started yet)

      - Break
        - Id
        - Duration

- Events (can be derived from EventTemplate, and populated from it)
  - Id
  - IsActive
  - Name
  - Description
  - PlannedStartTime
  - StartTime? (set once event started)
  - FinishedAt? (set when the referee finishes the event, scores are locked)
  - WinnerRevealedAt? (set when the referee reveals the winner)
  - ArchivedAt? (set when the admin archives the event, member photos are deleted)
  - MaxTeams (defaults to 2)
  - RefereePinHash? (null until the first phone opening the referee link sets it, cleared again by the organizer's reset)
  - RefereeSessionId? (the one signed in referee phone)
  - Teams
    - Team
      - Id
      - IsActive (false when the referee removes it before the first match)
      - Name
      - Color (e.g. Red, Blue)
      - PinHash? (set at team creation, cleared by the organizer's reset, the next phone sets a new one)
      - SessionId? (the one signed in team phone)
      - IsApproved (set by the referee before the first match)
      - Members (member ordering controls hot-seat order and spy ordering: hot seat follows member order, spy goes reverse member order)
        - Member
          - Id
          - IsActive (the on / off switch, disabled members keep their points)
          - Name
          - Picture? (deleted when the event is archived)
          - PhotoConsent (the member accepted the consent note, required for a picture)
          
  - Agenda
    - AgendaItem can be:
      - GameMatch:
        - Id
        - IsActive
        - Game (copied from template so editing that cannot affect it, it can be edited only until the match has not started yet)
        - StartAtSchedule (the referee chose "Start at HH:MM", it starts on its own at its computed time)
        - ReplayOfId? (set on a replay, the original is excluded)

      - Break
        - Id
        - Duration

  - States
    - MatchState
      - Id
      - MatchId
      - IsActive
      - StartTime? (set once match is started)
      - EndTime? (set once match ended)
      - TimeExtensions (array of seconds added / removed, can only be appended)
        - TimeExtension
          - Seconds
          - IsOvertime (added to break a tie after the time ran out)
      - EndedAt? (match time stopped, team scoring locked)
      - EndReason? (TimeUp, Referee, AllFinished, Abandoned)
      - Resumes (an ended match was resumed before certification: EndedAt, ResumedAt; the time in between does not count as match time)
      - Breaks 
        - MatchBreak
          - StartTime? (if not set => break is pending to start, e.g. after hot seat round end)
          - Duration
      - HotSeatStates
        - TeamHotSeatState
          - RoundStartTime?
          - TeamId
          - CurrentSpyId?
          - CurrentPlayerId?
      - CertifiedResult?
        - IsCertified (vs. being still edited)
        - CertifiedAt?
        - WinnerTeamId? (null on a draw, kept for history, the totals are always recomputed from the scores)
        - Adjustments
          - TeamResultAdjustments (member results won't be certified, and is for information only, they are not added between matches and have no effect on final result)
            - TeamId
            - RuleId
            - Adjustment (0 to leave it as is)
      - ScoreLog
        - ScoreLogItem
          - Id
          - Time
          - TeamId
          - RuleId
          - Delta
          - IsCertified? (only applicable for objectives / timed scoring events: null = pending referee decision, true = approved, false = rejected)
          - MemberId? (for hot seat assigned by default on server, otherwise it is not used, or must be set manually)

    - BreakState
      - BreakId
      - StartTime?
      - EndTime?

- AppSettings (stored next to the database, part of export / import)
  - Port
  - AdminPinHash? (null on first run, or after "Reset admin PIN" in the settings window)
  - Certificate (the long lived self-signed root, see Architecture)
  - DefaultLanguage (en / hu)

Times are registered by server. Score log items get a client generated Id, so an entry sent again after a reconnect is not counted twice.

## User workflow

When the dashboard is opened the first time (or after the admin PIN was reset in the settings window) the games and events page opens with a "Set the admin PIN" dialog (PIN and repeat, at least 6 digits). "Later" closes it and keeps the page read only, "Unlock editing" then opens it again.

On the games and events page the admin can:

- Games: user can add / edit / remove / restore games, configure their settings, edit their rules
- EventTemplates: user can add / edit / remove / restore event templates, configure their settings, set their agenda etc., once an event is defined it can be started. Starting it makes a copy of the template. Started events can still be edited to a limited degree, e.g. non-started matches can be removed, new matches can be added, scoring rules of non-started matches can be changed.

By defaults games and events are in read only mode, editing is unlocked by entering the admin pin.

These pages are desktop pages (used with mouse and keyboard on the PC during maintenance), so they use regular buttons and confirmation dialogs instead of slide controls:

- Games and events page: three columns, games (icon, name, description, tags such as "Hot seat · 60 s", "Spies", "25 min", "6 rules"; edit / remove, and "Show removed" to restore), event templates (summary, agenda strip, edit, "Start event"), and events (status, scores, "Open scoreboard" / "Open results", "Manage"). The header shows the EN / HU language toggle, and "Read only" with "Unlock editing" (admin PIN dialog, the PIN can be reset from the tray app settings), or "Editing unlocked" with "Lock".
- Removing and restoring works the same way for games, event templates and events (when editing is unlocked): each card has a "Remove" button, which hides it (IsActive = false, nothing is deleted). Each column has a "Show removed (n)" link at its end, which shows the removed items greyed out and struck through, with a "Restore" button. No confirmation is needed, as removing is reversible. Removing a game or template does not affect events which already use a copy of it. A running event cannot be removed, it has to be finished first.
- Events which are not running can also be archived ("Archive" on the event card, with a confirmation dialog, as it cannot be undone): this permanently deletes the member photos of the event (as promised in the photo consent text), and removes them from data exports. Scores, results and member names are kept, the event can still be opened, and members are shown with their initials. Archived events are marked "archived" and "photos deleted" on their card.
- Starting an event asks for confirmation, creates the event from a copy of the template, and links to its welcome page for the big screen (the screen shows one event's address, so the organizer opens the new one there; it does not switch on its own). If another event is running, it keeps its state and can be opened again.
- Game editor: general settings (name, description, icon, match length, hot seat on / off with round length, spies on / off with swap interval, which is replaced by a note when hot seat is on), the list of scoring rules (icon by type, name, type, points, flags: first team bonus, per member, limit, removed), and the selected rule's editor (name, type with a short explanation of each, points, then depending on the type: first team bonus, per member, limit, streak definition: count × action (a dropdown of the game's positive actions) within N seconds, with a note that streaks are counted automatically from the actions the team logs, the longest one an action completes, for the player who started it). Removed rules can be shown and restored. Changes are saved with Save / Discard; started events keep their own copy.
- Event editor (template): name, description, planned start time, number of teams (2 in this version), the agenda (times computed from the planned start, drag to reorder, length steppers, remove, "Edit rules" per match to tune that match's copy of the game), and an add panel (games from the library, breaks of 5 / 10 / 15 min). Header: Save, Discard and "Start event".
- Event editor (started event, opened with "Manage · PINs" on the event card of the games and events page, editing must be unlocked): the same, but played and running items are locked, and a "Teams and referee · PINs" card in the left column, below the event settings, lists the teams and the referee with "Reset PIN" (confirmation dialog; keeps scores and members, signs out the phone, the next phone opening the team or referee link sets a new PIN, the same way the referee sets the PIN at the start).

Clicking on started events can open their event page. At the start of the event we get the event start page, which:

- Shows the name and description of the event
- Shows the teams and their members
- Shows the agenda
- Offers a QR code to register teams, and another for the referee, different events can have different teams and referees. The admin page of the event can be used to reset the pins of the teams and referee if needed without deleting their related data.

The team QR code takes to a page which lists the registered teams, and offers "Create a new team" while there are free team slots (MaxTeams). Picking an existing team asks for its PIN on a numeric keypad (at least 6 digits, a limited number of attempts, then a short lockout). Only one phone can control a team at a time: signing in signs out the team's other phone. A forgotten PIN is reset by the organizer: the team is then marked "PIN reset · set a new one", and the next phone picking it sets a new PIN (entered twice, like the referee PIN). Once the first match has started, "Create a new team" is replaced by "Registration is closed". The page has an EN / HU toggle. The team creation ask:

- Page asks for team name, color (from a preset list, so colors are all different and vibrant for effects later), team PIN.
- Then team members:
  - Each requires a name
  - A photo (optional, see Photos) - photos will be used on the UI display people
  - Edit order: for hot seat mode with drag and drop
- The team controller can add and edit people until the first match starts, after that, people can only be added, but instead of removing members can be only disabled (this will prevent them being selected by hot-seat, scoring and spy mechanisms, and grayed out on the scoreboard)
- During the event, the team controller has a "Team" button in its header, which opens the same team screen as team creation, with some settings locked:
  - Team name, color and PIN are read only (the PIN can be reset by the organizer).
  - The hot seat order cannot be changed while a match is running (it can be changed between matches).
  - Each member has an on / off switch to disable or re-enable them (e.g. if they leave early, or return). Disabled members keep their points.
  - New members can be added, they join the end of the hot seat order.
  - If the current player or the current spy is disabled, their current round is finished (someone else from the team takes over physically), and they are skipped from the next round on.

While teams are added, they appear on the scoring dashboard with the names and images of participants.

#### Controller UI conventions

These apply to the team and referee controllers (phones):

- Any action which greatly alters the game state, or what players and spectators experience, is confirmed with a slide control instead of a single tap, to prevent accidental taps. This includes:
  - Referee: approving / rejecting objective claims, adding or removing match time, adding overtime, starting a break, ending a match, abandoning a match, certifying results, starting a match (now or at schedule), changing break time, saving agenda changes, removing a team before the first match, finishing the event, revealing the winner. Approving a team is a simple toggle, as it changes nothing until the first match starts.
  - Team: creating the team, and saving team changes (e.g. switching members on / off).
- Tapping such an action opens a confirmation sheet at the bottom of the screen, which describes the effect (e.g. "Time left becomes 22:47, the match ends at 18:40 instead of 18:30"), with a Cancel button in its header and the slider as its last element. Tapping outside the sheet also cancels.
- Edits made over several steps (agenda, team) are kept as a draft, with an "Unsaved changes" summary, a Discard button and a slide to save.
- Where it makes sense, the user can cancel: confirmation sheets, drafts (Discard), team creation (back / Cancel), a queued break (Cancel break), a scheduled match start (Cancel schedule), an objective report (Cancel report), objective decisions (Undo), an ended but not yet certified match (Undo / Resume match). Cancelling something that keeps the game going as it is does not need a slider.
- Submit-like controls (sign in keypad and button, save / certify sliders, Add to team, the referee's match actions) are in a footer fixed to the bottom of the screen, the rest of the screen scrolls above it.
- Connection: while the live connection is down, the screen is dimmed with a "Reconnecting…" popup (attempt count, retry countdown), which disappears on its own once it is back. Entries made just before are retried (they are not counted twice, see Data structure). When the same team or referee signs in on another phone, this phone shows "Signed in on another phone" with "Sign in again". The scoreboard shows the same "Reconnecting…" popup.

The team controllers will be also used for user reported score tracking. This score will be reported by each team, at the end of each match the referee will certify this score. Depending on how the game is organized, the teams might be managed by themselves, or helpers for each team. During each match, the team controllers offer buttons to add and remove instances of scorable events (positive or negative). Streak rules are listed with their count and an "Automatic" tag instead of the buttons, as they are counted from the actions (see Scoring); they always come after the actions which have buttons. At the top of the team controller a single line shows the own team's current match score and event total, each followed by the difference to the other team in a smaller font, green when leading, red when behind (e.g. "Match: 485 +100 | Event: 1,240 +135").

The list of rules has two tools beside its heading, both remembered on the phone:

- "Details" (an on / off pill) shows each action's and objective's description (the rule's description in the game editor) under its row, over the whole width; rules without a description show nothing extra, and the pill is only offered when a rule has one. It stays on for later matches and after a reload.
- "Most used first" sorts the actions once by this team's counts in the current match, most used first, equal counts in the game's order. The rows never move by themselves afterwards, so a finger finds them where they were (muscle memory). The order is kept on the phone for the game (the matches of a game share its rules), so a reload and the game's next match keep it; rules it does not name (new ones) come after it in the game's order. Tapping it again sorts again with the counts of the moment. While the phone's own order applies, a line under the heading says so ("Your order, kept on this phone") with a "Game order" link, which forgets it. A phone which cannot store anything (private browsing) still sorts, for as long as the page is open.

Points of per member rules are attributed as follows:

- In hot seat games, they are automatically assigned to the current player, there is no manual override (member scores are for information only).
- In other games, tapping + on a per member rule opens a "Who scored?" bottom sheet, with a horizontally scrollable row of the team's active member avatars. Tapping an avatar adds the point to that member, "Team only" adds it without a member, "Cancel" adds nothing. Rules which are not per member (e.g. objectives) do not show the sheet.
- A rule with a limit shows "max N" next to its points, and once reached, "limit reached" with a disabled + button.
- The minus button removes the team's latest instance of the rule (regardless of the member): it cancels it, as if it had never been logged (streaks follow), and a count never goes below zero. Objectives are reported with a "Report reached" button, which turns into "Cancel report" while the report is waiting for the referee's decision (e.g. if it was reported by mistake). Once the referee approved or rejected it, the report can no longer be cancelled by the team.

Outside a running match the team phone shows a waiting screen, which depends on the event phase:

- Before the event: "Waiting for the referee", with the approval status ("Waiting for approval" / "Approved by the referee"), the first match, and the hot seat order (with "Change", until the match starts).
- Break: the break countdown, the next match (time, game, mode, length), the hot seat order with "Change", and the event score so far. When the referee starts the match, the phone switches to scoring on its own.
- Match ended: "Waiting for the referee to certify", the team's locked report, and the event score before the match.
- Event finished: "And the winner is…" with the matches won, then the winner and the final score once revealed.

The referee will get a separate referee page from the QR code, if not set, they also need to specify a pin. After the pin is set, they must specify it to log in and be able to access the referee controls, these include:

- PIN: same numeric keypad as the team sign in. Setting it asks for the PIN twice (on mismatch it starts over). Signing in has the same attempt limit and lockout, and signs out the referee's other phone.
- Event control screen (shown whenever no match is running), its top card depends on the event phase:
  - Before the event: the joined teams (member count and names), each with an "Approve" toggle, and "Remove" for teams which are not approved (slide to confirm: the team leaves the event and the big screen, its phone is signed out, and its slot becomes free). "Start now" and "Start at schedule" for the first match are enabled once at least two teams joined and all of them are approved. Starting the first match closes team registration.
  - Match ended: the reported score, with "Certify results", and "Resume match" if it was ended by mistake.
  - Break: time left, with −1 / +1 / +5 min adjustments.
  - All matches played: "Finish event" (slide), which locks the scores and shows the final results on the big screen with the totals hidden, then "Reveal the winner" (slide), and a link to the results.
  - Below it an "Up next" card with the next agenda item, and a compact agenda overview (time, item, status: result with the winner's color, "Not certified", Now, Next).
- Agenda flow:
  - The match time stops when it runs out, or earlier when the referee taps "End match" or starts certifying (which opens the certification screen). From then on team scoring is locked, late corrections are made with the referee's adjustments. The time spent certifying does not count as match time. Until the results are certified, ending can be undone ("Undo" right after ending, "Resume match" on the certification and event control screens): the match time continues from where it stopped and team scoring is unlocked. If the match ended because its time ran out, resuming first asks how much time to add.
  - Breaks start automatically once the referee certifies the results of the match before them, there is no start button for them. If a match runs long (time extensions), or certifying takes a while, the break and everything after it shifts later, the agenda times are recalculated.
  - Matches always need the referee: "Start now" starts the match immediately (during a break this ends the break), "Start at HH:MM" sets it to start automatically at its scheduled time (e.g. when the break ends; a time which has passed starts it right away, with its full time), this can be cancelled. Extending the break moves the scheduled start with it.
  - If a match is not set to start at schedule, when the break time is up the big screen shows "Starting soon" until the referee starts it.
- Edit the agenda:
  - Upcoming items can be reordered (drag), removed, and break durations changed (5 min steps). The running item and played items stay in place.
  - Matches can be added from the game library (appended to the end, rules editable until it starts), breaks can be added (10 min by default).
  - Played matches can be excluded from the results (GameMatch.IsActive = false, restorable), or replayed (a copy is inserted after the current item, and the original result is excluded). Both are part of the agenda draft, and the save area shows their effect on the event totals.
  - Estimated end time of the event is shown. Edits are a draft: nothing changes on the big screen until the referee saves them with a slide control at the bottom ("Unsaved changes", with Discard).
- During match: add or remove time (−5 / +5 / +10 / +15 min), trigger breaks (including during matches, a queued break can be cancelled until it starts), end the match early (it then opens the certification). All of these are confirmed with a slide control, see Controller UI conventions.
- Certify scores after match, and also during (e.g. completion of main objective), this should pop up on their controller, and they can select to approve it or not (both approve and reject use a slide control to eliminate mis clicks: slide right to approve, slide left to reject, with an undo afterwards). Several claims are queued oldest first ("Needs your decision · 1 of 3", with the waiting ones listed below), the most recent decision stays undoable while the match runs.
- Live view: the referee usually watches the big screen, but the live screen also shows the provisional match score, and "Show team reports" opens a table of every rule with both teams' reported counts and points (objectives as Claimed / Done / Rejected), so the state can be checked without the big screen.
- Prompts: "All teams finished" (End match / Keep playing) and "Time is up · it's a tie" (+2 / +5 min overtime, or "Accept the draw · certify"), see Games and matches.
- Abandon: "Abandon match…" on the ended match and on the certification screen (slide on a confirmation sheet).
- Certification screen: per team tabs with the reported counts and the referee's adjustments (streaks have none of their own, they follow the adjustments of their action), the result line in the footer ("495 : 585 · Team Blue wins", or "Draw" with "Certify it as a draw, or resume the match and add overtime", the resume button then reads "Resume for overtime"), and the slide to certify.

The scoring board shows:
- Top center: match time remaining (it turns red in the last minute), with the event total of each team (including the current match) on its left and right side, in the team colors
- A panel for each team (based on the team reports - these are not certified, so might not be 100% accurate during the match)
  - The two panels are mirrored (title, score, breakdown, hot seat section), with the match scores at the outer edges of the screen, on each team's own side
  - The current match score is the largest number on the screen, the team's score before the match is shown small next to it ("Before match"). This is intentional: teams should enjoy winning a match, even if they are behind in the overall event.
  - Break down of each rule the team scored with: the count and points of the actions counted at least once (penalties too), reached objectives with a check icon, a first team bonus won, and an objective reported but not decided yet as "Claimed" (an "X" icon and an em dash instead of the points). Objectives not reached, a bonus not won and actions at ×0 are left out, each team's panel on its own, so the list grows as the team scores; before the team scored anything it reads "No points yet". A row which appears grows into its place, so the rows below it glide down. The match end screen lists the same rows.
- Top right: the next agenda item ("Up next", e.g. Break · 10 min) and the one after it ("Later", e.g. Match 3 · game name · 20 min)
- After a match ends, a match end / break screen is shown before the next agenda item (scores there are final once certified), so the live scoreboard does not need to mark scores as provisional
- Team members, each with their score in the current match in a small dark pill with a team colored outline, overlapping the bottom edge of their avatar circle (vertically centered on it) (only short term achievements are counted here, penalties are also counted, but zero and negative values are not shown at all)
- The gap between the two team panels is generous, and only shrinks when a team has so many members that their avatars need the space. Both panels always have the same width.
- Game modes:
  - Hot seat (with or without spies): see below.
  - Free play with spies: everyone plays at once, there is no hot seat section, members are listed without play order, the spy tags and the time until the next spy swap are shown.
  - Teams play together (no spies): the same, without spy tags and spy timers.
- Hot seat mode
  - Members are shown in hot seat order, each with a single status row, showing their role in the current round and their role in the next round (if any):
    - Current role: Playing, Spying or Disabled.
    - Next round role: next player, or next spy. Next spy is only shown in the last round before a spy swap, as otherwise the current spy stays.
    - Combined in one row, e.g. "Playing → spy", "Spying → play", "Next player", "Next spy".
    - A member is never next player and next spy at once, as the player of the next round is selected after the new spy is set aside.
    - In a single member team there is no real hot seat or spy swapping, the member is tagged "Player / spy".
  - Remaining time of the current hot seat round is shown at the bottom center, with the "Hot seat · round N" label above the countdown. Below it a progress bar fills from both sides (in the team colors) towards the center, the two sides touching when the round ends. The countdown changes color in the last 10 seconds.
  - Each team panel shows the time until their next spy swap
  - A gong sound triggered for hot seat switch, with a clock ticking picking up loudness 10 seconds before it, so it is not sudden
  - Browsers block audio until the user interacts with the page: on load the scoreboard creates an `AudioContext`, and if its state is `suspended` (or playback is rejected with `NotAllowedError`), it shows a "Tap to enable sound" overlay, which resumes audio when tapped
  - In hot seat mode in match breaks do not start immediately instead they start after current round (player) finishes
- Connection loss: a dimmed full screen "Reconnecting…" popup, see Controller UI conventions.
- Visual effects, see below

#### Scoreboard visual effects

The scoreboard should look lively, and react to the game as it happens.

- **Background:** no panel borders, instead the background is painted with each team's color from its side (left / right), fading out to a dark center. Team panels are semi-transparent with a blurred background (frosted glass, CSS `backdrop-filter`), so the team colors and particles behind them show through softened.
- **Spy fog:** spies have a slowly drifting fog around their avatar, and their avatar is slightly blurred and desaturated.
- **Burning avatars:** each member's avatar has a thin, pale ring in a lightened team color, with a soft, pulsing glow around it, flame tongues licking upwards from the upper half of the ring, and a few sparks drifting up. Its intensity (brightness and speed) follows the member's score relative to the best member score of the current match (across all teams). Each score event of the member adds a short flare. Spies burn dimmed (under the fog), disabled members do not burn.
- **Flames, embers and ash:** particles fly diagonally upwards from each team's side towards the center:
  - Each score event of a team emits a burst from its side, the burst size grows with the points earned (on a logarithmic scale, so large objectives are spectacular but do not flood the screen). Rapid consecutive events stack. A streak is a score event of its own when it forms (its points, a flare of the member who started it), on top of the action which completed it.
  - Between events, a continuous stream is emitted, driven by the team's **heat**. A hot team emits large flames and many fast embers, as the heat goes down the stream turns into fewer, slower embers, and finally mostly drifting ash.
  - Penalty events emit a small puff of ash instead of flames.
- **Heat** (per team, 0 to 1), computed on the scoreboard client from the live score log (using server times):
  - `rate` is the exponentially weighted moving average of positive points earned per second, with a half-life of about 20 seconds, so heat builds up during a streak of scoring and cools down within a minute when the team stops scoring. Penalties reduce `rate` by their point value.
  - To work with any game's point scale, heat is normalized: `heat = clamp(rate / reference, 0, 1)`, where `reference` is the highest `rate` seen by any team in the current match so far (with a sensible minimum, so the first few points of a match do not cause maximal heat).
  - Heat resets at the start of each match and goes to zero during breaks.
- **Implementation:** the effects are rendered on the GPU, with WebGPU where available and WebGL 2 as fallback (e.g. three.js, which supports both, or custom shaders), not with DOM elements:
  - A full screen canvas behind the UI draws the background glow, flames, embers and ash. A second, transparent canvas above the UI (`pointer-events: none`) is used for flames reaching onto the screen.
  - Realistic fire: a GPU particle simulation (compute shaders on WebGPU, texture ping-pong on WebGL 2), with flames as additive blended, noise animated sprites (or a small fluid / curl noise simulation), glowing embers with a short motion trail, and ash flakes which tumble and slowly fade.
  - Wind: a slowly changing noise field blows the embers and ash diagonally upwards towards the center, so the two teams' particles meet and swirl in the middle.
  - Driven by the score log: every score event adds a burst, the continuous stream follows the team's heat, penalties emit ash (see above).
  - Flames reaching onto the screen: when a team makes strong progress (heat close to 1, or a large objective), flame tongues rise from the bottom of its side in front of the panels for a few seconds, and fade back when the heat drops. They avoid the timer and the scores, so the important numbers stay readable.
  - Budget: a cap on live particles (scaled to the GPU, e.g. 2,000 to 20,000), a quality setting (high / low), and the 2D canvas fallback without the front layer if neither WebGPU nor WebGL 2 is available, so the effects stay smooth on the event laptop driving a large display.
  - Last fallback: when no renderer works at all (or the effects are switched off), the screen is not left static: a calm animated gradient in the teams' colors (slowly drifting soft glows, CSS only) stands in for the particles, behind the content; it stands still with reduced motion. The celebrations of the particles are missing then, everything else on the screen is the same.

#### Big screen scaling

The big screen pages (scoreboard, event start, match end, break, results) scale as a whole, like a video game HUD:

- They are laid out for a 1920 × 1080 reference, and every size (text, icons, avatars, spacing, effect sizes) is derived from one scale factor, `scale = min(width / 1920, height / 1080)` (e.g. as the root font size with `rem` based sizes), so the page looks the same on a laptop and on a 4K TV.
- Other aspect ratios are not letterboxed: the background, team colors and particles always fill the whole screen. The header and footer stick to the top and bottom edges, and the team sides to the left and right edges. Wider screens (21:9) widen the gap between the team panels, taller screens (16:10, 4:3) add the extra height between the panels and the member row. As the scale follows the smaller dimension, nothing is cut off.
- The browser's page zoom still works: zooming in makes the whole page proportionally larger and leaves less room, which the screens reflow into (smaller members, lists which scroll by themselves), zooming out the other way round, between 50 % and 125 % (beyond, the screen keeps the layout of the limit).

### Languages

- English and Hungarian. All UI texts are in translation files, the language can be switched at runtime without reloading (e.g. Transloco or ngx-translate in Angular). Names entered by users (games, rules, teams, members, events) are not translated.
- The default language is set in the settings window. The phone sign in pages (team, referee) and the games and events page have an EN / HU toggle, the choice is stored per device (local storage). The big screen follows the language chosen on the games and events page in the same browser, or the default.
- Numbers and times follow the language (e.g. 3,040 in English, 3 040 in Hungarian).

## Other notes

There can be a single team controller per team, and a single referee controller at a time. When a new device logs into the team controller or referee views the others are all logged out. The admin is not affected by this. This will prevent duplicate actions and related issues.

PINs have rate limiting, hashed in storage, the minimum length is 6 numbers.

Teams are only editable from the team controller.
Referee work can only be done from the referee controller.

Teams can only be added until the referee starts the first match (after approving every team), but members can be added or disabled / enabled at any time.

Security is kept simple on purpose, it is a team building event: anyone who opens the referee QR link while no referee PIN is set can set it and become the referee. This is accepted, the organizer can reset the referee PIN from the event's admin page at any time.

The events / agenda / games are edited from the dashboard with the admin role.
A somewhat reduced editing capability is maintained on agenda during the event by referee.

### Photos

- MVP: photos are cropped into a circle on the client, no background removal or other processing.
- Later: background removal on the server, using a small, .NET friendly stack (e.g. ONNX Runtime). The model must have a permissive license (e.g. MODNet or BiRefNet, verify the license before use). BRIA RMBG is not suitable, its weights are licensed for non-commercial use only, which is a problem for a company event regardless of the app being open source.
- Optional, later: stylized / painted portraits using an image editing model, with a retry button as results can vary. This needs a large model (GBs of weights, realistically a GPU), or a cloud API, in which case the consent note must state that photos are sent to an external service.

Add a consent note to store and show photo during the event, which can be deleted by archiving the event by the admin after it is closed. If photo is not added, placeholder can be shown instead.