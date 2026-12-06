/**
 * A text of the UI. `{name}` is replaced by the parameter of that name. Texts which depend on a number have a form
 * for one and for any other count, picked by the `count` parameter.
 */
export type Message = string | { readonly one: string; readonly other: string };

/**
 * The English texts, which also define the keys: the Hungarian file must have every one of them (see `hu.ts`).
 * Keys are grouped by their first segment. `errors.<code>` translates the problem codes of the server.
 */
export const en = {
  'app.name': 'Gameboard',

  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.language': 'Language',
  'common.loading': 'Loading…',
  'common.tryAgain': 'Try again',

  'live.reconnecting': 'Reconnecting…',
  'live.reconnecting.screen':
    'The scoreboard lost its connection to the Gameboard server. No scores are lost, it catches up as soon as it is back.',
  'live.reconnecting.team':
    'This phone lost its connection to the Gameboard server. Scores you entered are kept on the phone and sent when it is back. Check that the phone is on the event Wi-Fi.',
  'live.reconnecting.referee':
    'This phone lost its connection to the Gameboard server. Nothing you confirmed is lost. Check that the phone is on the event Wi-Fi.',
  'live.reconnecting.admin':
    'This page lost its connection to the Gameboard server. It catches up as soon as it is back.',
  'live.retryIn': 'Attempt {attempt} · retrying in {seconds} s',
  'live.connecting': 'Attempt {attempt} · connecting…',
  'live.signedOut.title': 'Signed in on another phone',
  'live.signedOut.team':
    '{team} was opened on another phone with the team PIN, so this one was signed out. Only one phone can control a team at a time. If the organizer reset the team PIN, the next phone sets a new one.',
  'live.signedOut.referee':
    'Someone signed in as referee on another phone, so this one was signed out. Only one phone can referee at a time. If the organizer reset the referee PIN, you need the new one.',
  'live.signedOut.anyTeam':
    'This team was opened on another phone with the team PIN, so this one was signed out. Only one phone can control a team at a time. If the organizer reset the team PIN, the next phone sets a new one.',
  'live.ended.title': 'Signed out',
  'live.ended.team':
    'The organizer reset the team PIN, or the team was removed from the event. Sign in again: after a reset, the next phone sets a new PIN.',
  'live.ended.referee':
    'The organizer reset the referee PIN. Sign in again: the next phone that opens the referee link sets a new PIN.',
  'live.ended.admin':
    'The admin PIN was reset in the Gameboard settings. Unlock editing with the new PIN.',
  'live.invalid': 'This sign in is not valid for this event on this server. Sign in again.',
  'live.eventGone.title': 'Event not found',
  'live.eventGone.text': 'It was removed, or the link is wrong. Ask the organizer for the QR code.',
  'live.signInAgain': 'Sign in again',
  'live.toLibrary': 'Games and events',

  'slide.done': 'Confirmed',
  'slide.busy': 'Sending…',

  'pin.digitsEntered': { one: '1 digit entered', other: '{count} digits entered' },
  'pin.digit': 'Digit {digit}',
  'pin.delete': 'Delete digit',
  'pin.keypad': 'PIN keypad',

  'errors.network':
    'No connection to the Gameboard server. Check that the device is on the event Wi-Fi and try again.',
  'errors.unknown': 'Something went wrong ({code}). Try again.',
  'errors.request.invalid':
    'The server could not read this request. Reload the page and try again.',
  'errors.event.notFound': 'This event was not found. It was removed, or the link is wrong.',
  'errors.session.required': 'Sign in first.',
  'errors.session.invalid': 'This sign in is not valid on this server. Sign in again.',
  'errors.session.revoked': 'Signed in on another phone. Sign in again to continue on this one.',
  'errors.session.ended': 'Your sign in ended. Sign in again.',
  'errors.session.forbidden': 'This sign in is not allowed to do that.',
  'errors.pin.wrong': {
    one: 'Wrong PIN · 1 attempt left',
    other: 'Wrong PIN · {count} attempts left',
  },
  'errors.pin.locked': 'Too many attempts · try again in {time}',
  'errors.pin.busy': 'Another sign in is being checked · try again in a moment',
  'errors.pin.invalid': 'The PIN is 6 to 12 digits.',
  'errors.pin.alreadySet': 'A PIN was set on another phone just now. Sign in with that PIN.',

  'screen.title': 'Scoreboard',
  'screen.teams': 'Teams',
  'screen.noTeams': 'No teams yet. Scan the team QR code to create one.',
  'screen.members': { one: '1 member', other: '{count} members' },
  'screen.agenda': 'Agenda',
  'screen.match': 'Match {number}',
  'screen.break': 'Break',

  'phase.beforeEvent': 'Before the event',
  'phase.matchRunning': 'Match running',
  'phase.matchPaused': 'Break in the match',
  'phase.matchEnded': 'Match ended',
  'phase.break': 'Break',
  'phase.waitingForMatch': 'Starting soon',
  'phase.allPlayed': 'All matches played',
  'phase.finished': 'And the winner is…',
  'phase.revealed': 'Final results',

  'team.word': 'Team',
  'team.placeholder':
    'The team controller is being built. Team sign in and scoring come with the next update.',
  'team.signedIn': 'Signed in as {team}',
  'referee.word': 'Referee',
  'referee.placeholder':
    'The referee controls are being built. Sign in and event control come with an update soon.',
  'referee.signedIn': 'Signed in as referee',

  'admin.title': 'Games and events',
  'admin.events': 'Events',
  'admin.noEvents': 'No events yet.',
  'admin.removed': 'removed',
  'admin.openScoreboard': 'Open scoreboard',
  'admin.teamLink': 'Team link',
  'admin.refereeLink': 'Referee link',
  'admin.placeholder': 'Editing games and event templates comes with an update soon.',
  'admin.kit': 'Check the phone controls (UI kit)',

  'kit.title': 'UI kit',
  'kit.intro':
    'The controls of the team and referee phones, to try them on this device. Nothing here changes an event.',
  'kit.slide': 'Slide to confirm',
  'kit.slideRight': 'Slide to approve',
  'kit.slideLeft': 'Slide to reject',
  'kit.slideReset': 'Reset the sliders',
  'kit.sheet': 'Confirmation sheet',
  'kit.sheetOpen': 'Open a confirmation sheet',
  'kit.sheetFail': 'The next confirmation fails',
  'kit.sheetTitle': 'Add 5 minutes?',
  'kit.sheetDetail': 'Time left becomes 22:47, the match ends at 18:40 instead of 18:35.',
  'kit.sheetSlide': 'Slide to add 5 min',
  'kit.sheetResult': 'Last result: {result}',
  'kit.confirmed': 'confirmed',
  'kit.cancelled': 'cancelled',
  'kit.numbers': 'Numbers',
  'kit.pin': 'PIN keypad',
  'kit.pinPrompt': 'Enter a PIN (at least 6 digits)',
  'kit.pinEntered': 'Entered {count} digits',
  'kit.submit': 'Check PIN',

  'notFound.title': 'Page not found',
  'notFound.text': 'The address is wrong, or the event was removed. Scan the QR code again.',
} satisfies Record<string, Message>;

export type TranslationKey = keyof typeof en;

/** The texts of a language: every key of the English file. */
export type Translations = Readonly<Record<TranslationKey, Message>>;
