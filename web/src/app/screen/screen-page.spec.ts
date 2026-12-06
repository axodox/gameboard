import { TestBed } from '@angular/core/testing';
import { agendaBreak, agendaMatch } from '../../testing/referee';
import { at, ScreenBed, screenMatch, screenView } from '../../testing/screen';
import { blueTeam } from '../../testing/team';
import { eventId, eventView, team } from '../../testing/views';
import { EventView } from '../core/api/models';
import { ScreenPage } from './screen-page';

describe('ScreenPage', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  const stage = () => bed.get('app-hud-stage');
  const screen = () =>
    [
      'app-event-start',
      'app-scoreboard',
      'app-screen-break',
      'app-match-end',
      'app-results',
    ].filter((selector) => bed.element.querySelector(selector));

  it('follows the event in the screen view, without a session', async () => {
    await bed.open(eventView());
    expect(bed.hubs.last.token).toBeNull();
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
  });

  it('shows nothing but the dark stage until the view arrives', async () => {
    bed.fixture = TestBed.createComponent(ScreenPage);
    bed.fixture.componentRef.setInput('event', eventId);
    await bed.fixture.whenStable();
    expect(screen()).toEqual([]);
    expect(stage().style.background).toBe('var(--bg)');
  });

  it('switches the screens with the phase of the event', async () => {
    await bed.open(eventView());
    expect(screen()).toEqual(['app-event-start']);
    await bed.push(screenView());
    expect(screen()).toEqual(['app-scoreboard']);
    await bed.push(screenView({ phase: 'matchEnded', match: screenMatch({ status: 'ended' }) }));
    expect(screen()).toEqual(['app-match-end']);
    await bed.push(
      screenView({
        phase: 'break',
        match: screenMatch({ status: 'certified', completedAt: at(-30) }),
        break: { itemId: 'b2', startedAt: at(-30), endsAt: at(570), seconds: 600 },
      }),
    );
    expect(screen()).toEqual(['app-match-end']);
    // A minute after the certification the break takes over
    await bed.later(30_000);
    expect(screen()).toEqual(['app-screen-break']);
    await bed.push(screenView({ phase: 'finished', winners: null }));
    expect(screen()).toEqual(['app-results']);
  });

  it('paints the colors of the teams from their sides, grey for a side without a team', async () => {
    await bed.open(eventView({ teams: [] }));
    expect(stage().style.background).toContain('rgba(38, 45, 59, 0.26)');

    await bed.push(eventView({ teams: [team(), blueTeam()] }));
    expect(stage().style.background).toContain('rgba(255, 138, 61, 0.26)');
    expect(stage().style.background).toContain('rgba(61, 165, 255, 0.26)');
  });

  describe('"Tap to enable sound"', () => {
    const prompt = () => ({
      overlay: bed.element.querySelector('.sound-backdrop') !== null,
      button: bed.element.querySelector('.sound-button') !== null,
    });

    it('covers the scoreboard of a hot seat round until the page gets a tap', async () => {
      await bed.open(screenView());
      expect(bed.get('.sound-backdrop').getAttribute('aria-label')).toBe('Tap to enable sound');
      expect(bed.text('.sound-title')).toBe('Tap to enable sound');
      expect(bed.text('.sound-text')).toContain('gong');
      expect(bed.element.querySelectorAll('.sound-panel svg').length).toBe(1);
      expect(prompt().button).toBe(false);

      bed.get('.sound-panel').click();
      await bed.later(0);
      expect(bed.audio!.resumes).toBe(1);
      expect(prompt()).toEqual({ overlay: false, button: false });
    });

    it('asks with a button on the other screens while a hot seat match is still to come', async () => {
      await bed.open(eventView());
      expect(prompt()).toEqual({ overlay: false, button: true });
      expect(bed.text('.sound-button')).toBe('Tap to enable sound');
      expect(bed.element.querySelectorAll('.sound-button svg').length).toBe(1);
      bed.get('.sound-button').click();
      await bed.later(0);
      expect(prompt()).toEqual({ overlay: false, button: false });
    });

    it('asks with a button on the scoreboard of a free play match before a hot seat one', async () => {
      const free = { ...screenMatch().game, hotSeatSeconds: 0 };
      await bed.open(
        screenView({
          match: screenMatch({ game: free, round: null }),
          agenda: [
            agendaMatch('i2', 1, 'running', { game: free }),
            agendaMatch('i3', 2, 'upcoming'),
          ],
        }),
      );
      expect(prompt()).toEqual({ overlay: false, button: true });
    });

    it('does not ask when no hot seat match is ahead, the sound is on or there is no Web Audio', async () => {
      const free = { ...screenMatch().game, hotSeatSeconds: 0 };
      const noHotSeat: EventView = screenView({
        match: screenMatch({ game: free, round: null }),
        agenda: [
          agendaMatch('i1', 1, 'done'),
          agendaBreak('b1', 'done'),
          agendaMatch('x', 2, 'upcoming', { isActive: false }),
          agendaMatch('i2', 3, 'running', { game: free }),
        ],
      });
      await bed.open(noHotSeat);
      expect(prompt()).toEqual({ overlay: false, button: false });

      bed.audio!.set('running');
      await bed.push(screenView());
      expect(prompt()).toEqual({ overlay: false, button: false });
    });

    it('stays silent in a browser without Web Audio', async () => {
      bed.audio = null;
      await bed.open(screenView());
      expect(prompt()).toEqual({ overlay: false, button: false });
    });
  });

  it('shows the Reconnecting popup when the connection is lost', async () => {
    await bed.open(eventView());
    bed.hubs.last.close();
    await bed.fixture.whenStable();
    expect(bed.element.querySelector('app-connection-overlay')?.classList.contains('screen')).toBe(
      true,
    );
    expect(bed.text('#live-title')).toBe('Reconnecting…');
    // The screen stays visible underneath
    expect(bed.text('h1')).toBe('Friday team building');
  });

  it('starts over when the address names another event', async () => {
    await bed.open(eventView());
    const other = 'a1b2c3d4-0000-4000-8000-0000000000ff';
    bed.fixture.componentRef.setInput('event', other);
    await bed.fixture.whenStable();
    expect(bed.hubs.made.length).toBe(2);
    expect(bed.hubs.last.joins).toEqual([['Join', other, 'screen']]);
  });
});
