import { TestBed } from '@angular/core/testing';
import { agendaBreak, agendaMatch } from '../../../testing/referee';
import { ScreenBed } from '../../../testing/screen';
import { blueTeam } from '../../../testing/team';
import { eventId, eventView, team } from '../../../testing/views';
import { MemberView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { qrShape } from '../qr-code';
import { addressRefreshMs } from '../site-address';

describe('EventStart', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  const time = (at: string) => TestBed.inject(I18n).timeOfDay(at);
  const members = (count: number): MemberView[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `p${i}`,
      name: `Person ${i}`,
      isActive: true,
      photo: null,
      photoConsent: false,
    }));

  it('welcomes everyone to the event', async () => {
    await bed.open(eventView());
    expect(bed.text('header .label')).toBe('Welcome to');
    expect(bed.text('h1')).toBe('Friday team building');
    expect(bed.text('header p')).toBe('Three rounds of games.');

    await bed.push(eventView({ description: '' }));
    expect(bed.element.querySelector('header p')).toBeNull();
  });

  it('shows the QR codes of the team and referee pages at the address phones reach', async () => {
    await bed.open(eventView());
    expect(bed.text('.join .placeholder')).toBe('Looking up the address…');
    expect(bed.element.querySelector('app-qr-code')).toBeNull();
    expect(bed.element.querySelector('.referee .address')).toBeNull();

    await bed.site('https://192.168.1.10:7190');
    const codes = bed.element.querySelectorAll('app-qr-code');
    expect([...codes].map((code) => code.getAttribute('aria-label'))).toEqual([
      'QR code of the team page',
      'QR code of the referee page',
    ]);
    expect(bed.text('.join .label')).toBe('Join your team');
    expect(bed.texts('.address')).toEqual([
      '192.168.1.10:7190/team/…',
      '192.168.1.10:7190/referee/…',
    ]);
    expect(bed.text('.hint')).toBe(
      'Scan to create a team or manage yours. You will need your team PIN.',
    );
    expect(bed.text('.referee-title')).toBe('Referee');
    // The codes hold the whole links
    expect([...codes].map((code) => code.querySelector('path')!.getAttribute('d'))).toEqual([
      qrShape(`https://192.168.1.10:7190/team/${eventId}`).path,
      qrShape(`https://192.168.1.10:7190/referee/${eventId}`).path,
    ]);
  });

  it('asks for the address again from time to time, and keeps the last one on errors', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await bed.open(eventView());
      await bed.site('https://192.168.1.10:7190');

      vi.advanceTimersByTime(addressRefreshMs);
      for (const request of bed.http.match('/api/site-address')) {
        request.flush({ status: 500 }, { status: 500, statusText: 'Server Error' });
      }
      await bed.later(0);
      expect(bed.texts('.address')).toEqual([
        '192.168.1.10:7190/team/…',
        '192.168.1.10:7190/referee/…',
      ]);

      vi.advanceTimersByTime(addressRefreshMs);
      await bed.site('https://10.0.0.5');
      expect(bed.texts('.address')).toEqual(['10.0.0.5/team/…', '10.0.0.5/referee/…']);

      // No more questions once the screen moved on
      bed.fixture.destroy();
      vi.advanceTimersByTime(addressRefreshMs);
      expect(bed.http.match('/api/site-address')).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the teams as they register, and a free slot for each team still to come', async () => {
    await bed.open(eventView());
    expect(bed.text('.teams .label')).toBe('Teams');
    expect(bed.texts('.team h2')).toEqual(['Team Orange']);
    expect(bed.texts('.team .count')).toEqual(['2 members']);
    expect(bed.texts('.team .name')).toEqual(['Anna', 'Bence']);
    expect(bed.texts('.free')).toEqual(['+Waiting for a team to join…']);
    expect(bed.get('.team .dot').style.background).toBe('rgb(255, 138, 61)');
    // The effects draw a halo around the members switched on
    expect(bed.looks()).toEqual({ Anna: { heat: 0.3, burning: false }, Bence: null });

    await bed.push(eventView({ teams: [team(), blueTeam()] }));
    expect(bed.texts('.team h2')).toEqual(['Team Orange', 'Team Blue']);
    expect(bed.texts('.team .count')).toEqual(['2 members', '1 member']);
    expect(bed.texts('.free')).toEqual([]);

    // More teams than the event has room for (the limit was lowered): no free slot
    await bed.push(eventView({ maxTeams: 1, teams: [team(), blueTeam()] }));
    expect(bed.texts('.free')).toEqual([]);
  });

  it('makes the members of large teams smaller, so the teams still fit', async () => {
    const zoom = () => bed.get('.members').style.zoom;
    bed.screen(1920, 1080);
    await bed.open(eventView({ teams: [] }));
    expect(bed.texts('.free').length).toBe(2);

    // Two teams on the reference screen: six members fill a row, eight at 80 %, two rows of them up to 16, ten at 65 %
    await bed.push(eventView({ teams: [team({ members: members(6) }), blueTeam()] }));
    expect(zoom()).toBe('1');
    await bed.push(eventView({ teams: [team({ members: members(7) }), blueTeam()] }));
    expect(zoom()).toBe('0.8');
    await bed.push(eventView({ teams: [team({ members: members(16) }), blueTeam()] }));
    expect(zoom()).toBe('0.8');
    await bed.push(eventView({ teams: [team(), blueTeam({ members: members(17) })] }));
    expect(zoom()).toBe('0.65');

    // A single team keeps the room of the free slot's card: two rows at full size
    await bed.push(eventView({ teams: [team({ members: members(7) })] }));
    expect(zoom()).toBe('1');
    // Without a description the teams get its line too: twelve members in two rows
    await bed.push(eventView({ description: '', teams: [team({ members: members(12) })] }));
    expect(zoom()).toBe('1');
  });

  it('fits the teams, the codes and the agenda on a screen zoomed in', async () => {
    // 125 % leaves 96 × 54 rem: five members still fit a row at 65 %
    bed.screen(1920, 1080, 1.25);
    await bed.open(eventView({ teams: [team({ members: members(5) }), blueTeam()] }));
    expect(bed.get('.members').style.zoom).toBe('0.65');
    // Teams which do not fit even at half size scroll
    await bed.push(eventView({ teams: [team({ members: members(17) }), blueTeam()] }));
    expect(bed.get('.members').style.zoom).toBe('0.5');
  });

  it('shows the agenda with its approximate times and the game modes', async () => {
    const hotSeat = eventView().agenda[0].game!;
    const view = eventView({
      agenda: [
        agendaMatch('i1', 1, 'next'),
        agendaBreak('b1', 'upcoming'),
        agendaMatch('i2', 2, 'upcoming', { game: { ...hotSeat, spySwapSeconds: 0 } }),
        agendaMatch('x', 3, 'excluded', { isActive: false }),
        agendaMatch('i3', 3, 'upcoming', {
          game: { ...hotSeat, hotSeatSeconds: 0, matchSeconds: 900 },
        }),
      ],
      estimatedEnd: '2026-12-06T19:00:00Z',
    });
    await bed.open(view);
    expect(bed.text('.agenda-head .label')).toBe('Agenda');
    expect(bed.text('.span')).toBe(
      `${time('2026-12-06T17:30:00Z')} – ${time('2026-12-06T19:00:00Z')} approx.`,
    );
    expect(bed.texts('.item .item-title')).toEqual([
      'Quick race',
      'Break',
      'Quick race',
      'Quick race',
    ]);
    expect(bed.texts('.item .detail')).toEqual([
      'Match 1 · Hot seat · spies',
      'Match 2 · Hot seat',
      'Match 3 · Free play · spies',
    ]);
    expect(bed.texts('.item .length')).toEqual(['20 min', '10 min', '20 min', '15 min']);
    expect(bed.texts('.item .time')[0]).toBe(time('2026-12-06T17:30:00Z'));
    expect(bed.element.querySelectorAll('.item.break').length).toBe(1);
    expect(bed.text('.note')).toBe(
      'Times are approximate, and are updated as the event progresses.',
    );
  });

  it('leaves out the span of an empty agenda', async () => {
    await bed.open(eventView({ agenda: [] }));
    expect(bed.element.querySelector('.span')).toBeNull();
    expect(bed.text('footer')).toBe('Waiting for the referee');
  });

  it('says what the screen waits for: the referee, or the scheduled start', async () => {
    await bed.open(eventView());
    expect(bed.text('footer')).toBe('Waiting for the referee to start Match 1');

    const scheduled = eventView();
    scheduled.agenda[0] = {
      ...scheduled.agenda[0],
      startAtSchedule: true,
      scheduledStart: '2026-12-06T17:30:00Z',
    };
    await bed.push(scheduled);
    expect(bed.text('footer')).toBe(
      `Match 1 starts automatically at ${time('2026-12-06T17:30:00Z')}`,
    );
  });
});
