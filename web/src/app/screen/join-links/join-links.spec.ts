import { at, ScreenBed, screenMatch, screenView } from '../../../testing/screen';
import { blueId, orangeId, settle } from '../../../testing/team';
import { eventId, eventView } from '../../../testing/views';
import { qrShape } from '../qr-code';
import { doubleTapMs } from './join-links-dialog';

describe('JoinLinks', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  afterEach(() => bed.element.remove());

  const site = 'https://192.168.1.10:7190';
  const button = () => bed.element.querySelector<HTMLButtonElement>('button.show');
  const dialog = () =>
    bed.element.querySelector<HTMLElement>('app-join-links-dialog [role=dialog]');
  const focused = () => document.activeElement;

  /** The scoreboard, attached to the document so the focus moves. */
  const openScoreboard = async () => {
    await bed.open(screenView());
    document.body.appendChild(bed.element);
  };
  const show = async () => {
    button()!.click();
    await settle(bed.fixture);
  };
  const key = (key: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey, cancelable: true, bubbles: true });
    (focused() ?? document.body).dispatchEvent(event);
    return event;
  };

  it('is on every screen but the event start, which shows the QR codes itself', async () => {
    await bed.open(eventView());
    expect(button()).toBeNull();

    await bed.push(screenView());
    expect(bed.element.querySelector('app-scoreboard')).not.toBeNull();
    expect(button()).not.toBeNull();
    await bed.push(screenView({ phase: 'matchEnded', match: screenMatch({ status: 'ended' }) }));
    expect(bed.element.querySelector('app-match-end')).not.toBeNull();
    expect(button()).not.toBeNull();
    await bed.push(
      screenView({
        phase: 'break',
        match: screenMatch({ status: 'certified', completedAt: at(-120) }),
        break: { itemId: 'b2', startedAt: at(-120), endsAt: at(480), seconds: 600 },
      }),
    );
    expect(bed.element.querySelector('app-screen-break')).not.toBeNull();
    expect(button()).not.toBeNull();
    await bed.push(screenView({ phase: 'finished', winners: null }));
    expect(bed.element.querySelector('app-results')).not.toBeNull();
    expect(button()).not.toBeNull();
  });

  it('is a quiet QR button which says what it opens', async () => {
    await openScoreboard();
    const show = button()!;
    expect(show.getAttribute('aria-label')).toBe('Show the join links');
    expect(show.title).toBe('Join links');
    expect(show.getAttribute('aria-haspopup')).toBe('dialog');
    expect(show.getAttribute('aria-expanded')).toBe('false');
    expect(show.classList.contains('pressed')).toBe(false);
    expect(show.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(dialog()).toBeNull();
    // Nothing is asked of the server until the dialog opens
    expect(bed.http.match('/api/site-address')).toEqual([]);
  });

  it('opens the join links of the teams and the referee, at the address phones reach', async () => {
    await openScoreboard();
    await show();
    expect(button()!.getAttribute('aria-expanded')).toBe('true');
    expect(button()!.classList.contains('pressed')).toBe(true);
    const shown = dialog()!;
    expect(shown.getAttribute('aria-modal')).toBe('true');
    expect(bed.text('#' + shown.getAttribute('aria-labelledby'))).toBe('Join links');
    expect(bed.text('#' + shown.getAttribute('aria-describedby'))).toBe(
      'Scan with a phone camera, or open the link. Each one still asks for its PIN.',
    );
    expect(bed.get('.close').getAttribute('aria-label')).toBe('Close');
    // The cards wait for the address
    expect(bed.texts('.card .name')).toEqual(['Team Orange', 'Team Blue', 'Referee']);
    expect(bed.texts('.placeholder')).toEqual(Array(3).fill('Looking up the address…'));
    expect(bed.element.querySelector('.card a')).toBeNull();

    await bed.site(site);
    const links = [
      `${site}/team/${eventId}/sign-in/${orangeId}`,
      `${site}/team/${eventId}/sign-in/${blueId}`,
      `${site}/referee/${eventId}`,
    ];
    expect(bed.element.querySelector('.placeholder')).toBeNull();
    const codes = [...bed.element.querySelectorAll('.card app-qr-code')];
    expect(codes.map((code) => code.getAttribute('aria-label'))).toEqual([
      'QR code of the sign in of Team Orange',
      'QR code of the sign in of Team Blue',
      'QR code of the referee page',
    ]);
    expect(codes.map((code) => code.getAttribute('data-link'))).toEqual(links);
    expect(codes.map((code) => code.querySelector('path')!.getAttribute('d'))).toEqual(
      links.map((link) => qrShape(link).path),
    );
    const anchors = [...bed.element.querySelectorAll<HTMLAnchorElement>('.card a')];
    expect(anchors.map((anchor) => anchor.href)).toEqual(links);
    expect(anchors.map((anchor) => anchor.title)).toEqual(links);
    // A link opens in a new tab, so the screen stays
    expect(anchors.map((anchor) => [anchor.target, anchor.rel])).toEqual(
      Array(3).fill(['_blank', 'noopener']),
    );
    expect(bed.texts('.card a')).toEqual([
      '192.168.1.10:7190/team/…',
      '192.168.1.10:7190/team/…',
      '192.168.1.10:7190/referee/…',
    ]);
    expect(bed.texts('.hint')).toEqual([
      'Opens the sign in of Team Orange.',
      'Opens the sign in of Team Blue.',
      'Opens the referee sign in.',
    ]);
    // Each card in its team's color, the referee's white
    expect(
      [...bed.element.querySelectorAll<HTMLElement>('.card .dot')].map(
        (dot) => dot.style.background,
      ),
    ).toEqual(['rgb(255, 138, 61)', 'rgb(61, 165, 255)', 'var(--text)']);
  });

  it('takes the focus to ✕, keeps Tab inside, and gives the focus back to the button', async () => {
    await openScoreboard();
    button()!.focus();
    await show();
    await bed.site(site);
    const close = bed.get('.close');
    const anchors = [...bed.element.querySelectorAll<HTMLElement>('.card a')];
    expect(focused()).toBe(close);

    // Shift+Tab from the first control goes round to the last, Tab from the last back to the first
    expect(key('Tab', true).defaultPrevented).toBe(true);
    expect(focused()).toBe(anchors[2]);
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(focused()).toBe(close);
    // Between them the browser moves the focus
    expect(key('Tab').defaultPrevented).toBe(false);
    anchors[0].focus();
    expect(key('Tab', true).defaultPrevented).toBe(false);
    // The focus somewhere else (a click on the page behind) comes back in
    (document.activeElement as HTMLElement).blur();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(focused()).toBe(close);
    // Other keys do nothing
    expect(key('Enter').defaultPrevented).toBe(false);
    expect(dialog()).not.toBeNull();

    close.click();
    await settle(bed.fixture);
    expect(dialog()).toBeNull();
    expect(focused()).toBe(button());
    expect(button()!.getAttribute('aria-expanded')).toBe('false');
    expect(button()!.classList.contains('pressed')).toBe(false);
  });

  it('stays open while the screen moves on, and follows the teams', async () => {
    await openScoreboard();
    await show();
    await bed.push(screenView({ phase: 'matchEnded', match: screenMatch({ status: 'ended' }) }));
    expect(bed.element.querySelector('app-match-end')).not.toBeNull();
    expect(dialog()).not.toBeNull();
    const [orange, blue] = screenView().teams;
    await bed.push(
      screenView({
        phase: 'matchEnded',
        match: screenMatch({ status: 'ended' }),
        teams: [orange, { ...blue, name: 'Team Sky' }],
      }),
    );
    expect(bed.texts('.card .name')).toEqual(['Team Orange', 'Team Sky', 'Referee']);
  });

  it('closes with Escape', async () => {
    await openScoreboard();
    await show();
    key('Escape');
    await settle(bed.fixture);
    expect(dialog()).toBeNull();
    expect(focused()).toBe(button());
  });

  it('closes with a click outside, not with one inside, nor with a double tap on the button', async () => {
    await openScoreboard();
    await show();
    // The second tap of a double tap lands on the dimmed page, which now covers the button
    bed.now += doubleTapMs - 1;
    bed.get('.backdrop').click();
    await settle(bed.fixture);
    expect(dialog()).not.toBeNull();

    bed.now += 1;
    bed.get('.card').click();
    dialog()!.click();
    await settle(bed.fixture);
    expect(dialog()).not.toBeNull();

    bed.get('.backdrop').click();
    await settle(bed.fixture);
    expect(dialog()).toBeNull();
  });

  it('stops asking for the address once closed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await openScoreboard();
      await show();
      await bed.site(site);
      bed.get('.close').click();
      await settle(bed.fixture);
      vi.advanceTimersByTime(60_000);
      expect(bed.http.match('/api/site-address')).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('speaks Hungarian', async () => {
    await openScoreboard();
    bed.language('hu');
    await settle(bed.fixture);
    expect(button()!.getAttribute('aria-label')).toBe('Csatlakozási linkek megjelenítése');
    await show();
    await bed.site(site);
    expect(bed.text('#join-links-title')).toBe('Csatlakozási linkek');
    expect(bed.texts('.card .name')).toEqual(['Team Orange', 'Team Blue', 'Játékvezető']);
    expect(bed.texts('.hint')).toEqual([
      'A(z) Team Orange bejelentkezését nyitja meg.',
      'A(z) Team Blue bejelentkezését nyitja meg.',
      'A játékvezetői bejelentkezést nyitja meg.',
    ]);
    expect(bed.get('.close').getAttribute('aria-label')).toBe('Bezárás');
  });
});
