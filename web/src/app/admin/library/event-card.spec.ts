import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n';
import { eventSummary } from '../../../testing/admin';
import { eventCard } from './event-card';

describe('eventCard', () => {
  let i18n: I18n;
  const started = '2026-12-05T16:30:00Z';
  const finished = '2026-12-05T19:00:00Z';

  beforeEach(() => (i18n = TestBed.inject(I18n)));

  const card = (overrides: Parameters<typeof eventSummary>[0]) =>
    eventCard(eventSummary(overrides), i18n);
  const at = (time: string) => `${i18n.date(started)}, ${i18n.timeOfDay(time)}`;

  it('shows a running match with the score so far', () => {
    const shown = card({});
    expect(shown.status).toBe('Running · Match 2 of 3');
    expect(shown.tone).toBe('green');
    expect(shown.running).toBe(true);
    expect(shown.when).toBe(`Started ${at(started)}`);
    expect(shown.score!.teams.map((team) => team.total)).toEqual([755, 720]);
    expect(shown.score!.note).toBe('so far');
    expect(shown.open).toBe('admin.openScoreboard');
  });

  it('shows an event waiting for its teams', () => {
    const shown = card({ phase: 'beforeEvent', startedAt: null, currentMatch: null });
    expect([shown.status, shown.tone, shown.running]).toEqual([
      'Waiting for teams',
      'yellow',
      false,
    ]);
    expect(shown.when).toBe(
      `Planned for ${i18n.date('2026-12-05T16:30:00Z')}, ${i18n.timeOfDay('2026-12-05T16:30:00Z')}`,
    );
    expect(shown.score).toBeNull();
    expect(shown.open).toBe('admin.openWelcome');
  });

  it('shows breaks and an event whose matches are all played', () => {
    expect(card({ phase: 'break' }).status).toBe('Running · Break');
    expect(card({ phase: 'waitingForMatch' }).status).toBe('Running · Break');
    expect(card({ phase: 'allPlayed' }).status).toBe('Running · All played');
  });

  it('shows a finished event: hidden totals, the winner, a tie', () => {
    const hidden = card({ phase: 'finished', finishedAt: finished });
    expect([hidden.status, hidden.tone, hidden.running]).toEqual(['Finished', 'neutral', false]);
    expect(hidden.when).toBe(`${at(started)} – ${i18n.timeOfDay(finished)}`);
    expect(hidden.score!.note).toBe('winner not revealed yet');
    expect(hidden.open).toBe('admin.openResults');
    const revealed = {
      phase: 'revealed' as const,
      finishedAt: finished,
      winnerRevealedAt: finished,
    };
    expect(card(revealed).score!.note).toBe('Team Orange won');
    const tie = card({
      ...revealed,
      teams: [
        { id: 'a', name: 'A', color: '#fff', total: 10 },
        { id: 'b', name: 'B', color: '#000', total: 10 },
      ],
    });
    expect(tie.score!.note).toBe('tie · both teams won');
  });

  it('hides totals it does not have, and scores with fewer than two teams', () => {
    expect(card({ teams: [eventSummary().teams[0]] }).score).toBeNull();
    const withheld = eventSummary().teams.map((team) => ({ ...team, total: null }));
    expect(card({ finishedAt: finished, teams: withheld }).score).toBeNull();
  });

  it('marks archived and removed events', () => {
    const archived = card({ phase: 'revealed', finishedAt: finished, archivedAt: finished });
    expect(archived.status).toBe('Finished · archived');
    expect(archived.when).toBe(
      `${i18n.date(started)}, ${i18n.timeOfDay(started)} – ${i18n.timeOfDay(finished)} · photos deleted`,
    );
    const removed = card({ isActive: false });
    expect([removed.status, removed.tone]).toEqual(['Removed', 'pink']);
  });
});
