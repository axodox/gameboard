import { agendaBreak, agendaMatch } from '../../testing/referee';
import { at, screenMatch, screenTeams, screenView, viewTime } from '../../testing/screen';
import { blueId, orangeId } from '../../testing/team';
import { EventPhase } from '../core/api/models';
import {
  comingItems,
  glowStrengths,
  headlineSize,
  leaders,
  matchCount,
  matchEndSeconds,
  nextMatch,
  screenOf,
  sideGlow,
  winnerOf,
  winningSides,
} from './screen-state';

describe('screenOf', () => {
  it.each<[EventPhase, string]>([
    ['beforeEvent', 'start'],
    ['matchRunning', 'scoreboard'],
    ['matchPaused', 'break'],
    ['matchEnded', 'matchEnd'],
    ['allPlayed', 'matchEnd'],
    ['finished', 'results'],
    ['revealed', 'results'],
  ])('shows %s on the %s screen', (phase, kind) => {
    expect(screenOf(screenView({ phase }), viewTime)).toBe(kind);
  });

  it.each<EventPhase>(['break', 'waitingForMatch'])(
    'keeps a completed match on the screen for a minute into %s',
    (phase) => {
      const view = screenView({
        phase,
        match: screenMatch({ status: 'certified', completedAt: at(0) }),
      });
      expect(screenOf(view, viewTime)).toBe('matchEnd');
      expect(screenOf(view, viewTime + matchEndSeconds * 1000 - 1)).toBe('matchEnd');
      expect(screenOf(view, viewTime + matchEndSeconds * 1000)).toBe('break');
    },
  );

  it('leaves the last match end once a break after it ended, as the final results come next', () => {
    const agenda = [
      agendaMatch('i1', 1, 'done'),
      agendaBreak('b1', 'done'),
      agendaMatch('x', 2, 'excluded', { isActive: false }),
    ];
    const view = screenView({
      phase: 'allPlayed',
      agenda,
      match: screenMatch({ status: 'certified', completedAt: at(-900) }),
    });
    expect(screenOf(view, viewTime)).toBe('break');
  });

  it('shows the break without a match, or a match which is not completed', () => {
    expect(screenOf(screenView({ phase: 'break', match: null }), viewTime)).toBe('break');
    expect(screenOf(screenView({ phase: 'break' }), viewTime)).toBe('break');
  });
});

describe('the agenda of the screens', () => {
  const view = screenView({
    agenda: [
      agendaMatch('i1', 1, 'done'),
      agendaMatch('x', 2, 'excluded', { isActive: false }),
      agendaMatch('i2', 3, 'running'),
      agendaBreak('b1', 'next'),
      agendaMatch('i3', 4, 'upcoming'),
    ],
  });

  it('lists the items still to come, without one', () => {
    expect(comingItems(view).map((item) => item.id)).toEqual(['i2', 'b1', 'i3']);
    expect(comingItems(view, 'i2').map((item) => item.id)).toEqual(['b1', 'i3']);
  });

  it('finds the next match to play, if any', () => {
    expect(nextMatch(view)?.id).toBe('i3');
    expect(nextMatch(screenView({ agenda: [agendaMatch('i1', 1, 'done')] }))).toBeNull();
  });

  it('counts the matches', () => {
    expect(matchCount(view)).toBe(4);
  });
});

describe('the glows of the sides', () => {
  it('paints each team color from its side, fading to the middle', () => {
    expect(sideGlow('#FF8A3D', '#3DA5FF', 0.4, 0.2)).toBe(
      'linear-gradient(90deg, rgba(255, 138, 61, 0.4) 0%, rgba(255, 138, 61, 0.12) 26%, rgba(11, 14, 20, 0) 46%, ' +
        'rgba(11, 14, 20, 0) 54%, rgba(61, 165, 255, 0.06) 74%, rgba(61, 165, 255, 0.2) 100%), var(--bg)',
    );
  });

  it('says which of two scores won', () => {
    expect(winnerOf(40, 30)).toBe(0);
    expect(winnerOf(-10, 0)).toBe(1);
    expect(winnerOf(20, 20)).toBeNull();
  });

  it('makes long headlines smaller, so they stay on one line', () => {
    expect(headlineSize('Team Orange wins the event!', 4.5)).toBe('4.5rem');
    // A 40 character team name
    expect(headlineSize(`${'W'.repeat(40)} wins the event!`, 4.5)).toBe(`${200 / 56}rem`);
  });

  it('finds the leaders of a match, both on a draw', () => {
    expect(leaders(screenMatch())).toEqual([orangeId]);
    const draw = screenMatch();
    draw.teams[1].total = 30;
    expect(leaders(draw)).toEqual([orangeId, blueId]);
  });

  it('burns brighter on the winner side of a certified match and the revealed results', () => {
    const view = screenView();
    expect(glowStrengths('start', view)).toEqual([0.26, 0.26]);
    expect(glowStrengths('scoreboard', view)).toEqual([0.34, 0.34]);
    expect(glowStrengths('break', view)).toEqual([0.18, 0.18]);
    expect(
      glowStrengths('matchEnd', screenView({ match: screenMatch({ status: 'ended' }) })),
    ).toEqual([0.26, 0.26]);
    expect(
      glowStrengths('matchEnd', screenView({ match: screenMatch({ status: 'certified' }) })),
    ).toEqual([0.42, 0.22]);
    expect(
      glowStrengths('matchEnd', screenView({ match: screenMatch({ status: 'abandoned' }) })),
    ).toEqual([0.14, 0.14]);
    expect(glowStrengths('results', screenView({ winners: null }))).toEqual([0.22, 0.22]);
    expect(glowStrengths('results', screenView({ winners: [blueId] }))).toEqual([0.14, 0.46]);
    expect(
      glowStrengths('results', screenView({ teams: screenTeams(), winners: [orangeId, blueId] })),
    ).toEqual([0.46, 0.46]);
  });
});

describe('winningSides', () => {
  it('names the winning sides of a certified match and of the revealed results, for the glow and the effects', () => {
    const certified = screenView({ match: screenMatch({ status: 'certified' }) });
    expect(winningSides('matchEnd', certified)).toEqual([true, false]);
    expect(
      winningSides('matchEnd', screenView({ match: screenMatch({ status: 'ended' }) })),
    ).toBeNull();
    expect(winningSides('results', screenView({ winners: null }))).toBeNull();
    expect(winningSides('results', screenView({ winners: [blueId] }))).toEqual([false, true]);
    expect(
      winningSides('results', screenView({ teams: screenTeams(), winners: [orangeId, blueId] })),
    ).toEqual([true, true]);
    expect(winningSides('scoreboard', certified)).toBeNull();
  });
});
