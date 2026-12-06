import { agendaBreak, agendaMatch } from '../../../testing/referee';
import { TestBed } from '@angular/core/testing';
import { at, ScreenBed, screenMatch, screenTeams, screenView } from '../../../testing/screen';
import { role, ruleScore } from '../../../testing/team';
import { MatchView, TeamMatchView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';

describe('MatchEnd', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  /** Match 2 over: Orange 30 : 20 by default, with `changes` of each team's line. */
  const ended = (
    overrides: Partial<MatchView> = {},
    orange: Partial<TeamMatchView> = {},
    blue: Partial<TeamMatchView> = {},
  ) => {
    const match = screenMatch({ status: 'ended', endsAt: null, round: null, ...overrides });
    return screenView({
      phase: 'matchEnded',
      match: {
        ...match,
        teams: [
          { ...match.teams[0], ...orange },
          { ...match.teams[1], ...blue },
        ],
      },
    });
  };
  const opacities = () =>
    [...bed.element.querySelectorAll<HTMLElement>('.hero .score')].map(
      (score) => score.style.opacity,
    );

  it('shows the scores while the referee has not certified them', async () => {
    await bed.open(ended());
    expect(bed.text('header .label')).toBe('Friday team building · Match 2 of 3 complete');
    expect(bed.text('h1')).toBe('Quick race');
    expect(bed.text('.chip')).toBe('Waiting for the referee to certify');
    expect(bed.get('.chip').style.color).toBe('var(--yellow)');
    expect(bed.element.querySelector('.chip svg')).toBeNull();
    expect(bed.text('h2')).toBe('Match over');
    expect(bed.texts('.hero .name')).toEqual(['Team Orange', 'Team Blue']);
    expect(bed.texts('.hero .score')).toEqual(['30', '20']);
    expect(opacities()).toEqual(['1', '1']);
  });

  it('says when the time is up on a tie', async () => {
    await bed.open(ended({ isTiePending: true }, { total: 20 }));
    expect(bed.text('.chip')).toBe('Time is up · it’s a tie');
  });

  it('crowns the winner once certified, with the breakdowns and the event totals', async () => {
    const orange: Partial<TeamMatchView> = {
      rules: [
        ruleScore('summit', { claim: 'approved', points: 200 }),
        ruleScore('coins', { reported: 2, adjustment: 1, counted: 3, points: 30 }),
        ruleScore('falls'),
      ],
      total: 230,
    };
    await bed.open(ended({ status: 'certified' }, orange));
    expect(bed.text('.chip')).toBe('Certified by the referee');
    expect(bed.element.querySelector('.chip svg')).not.toBeNull();
    expect(bed.text('h2')).toBe('Team Orange wins the match!');
    expect(bed.get('h2').style.color).toBe('rgb(255, 138, 61)');
    expect(opacities()).toEqual(['1', '0.75']);

    expect(bed.texts('.breakdown > .label')).toEqual([
      'Team Orange · breakdown',
      'Team Blue · breakdown',
    ]);
    expect(bed.texts('.breakdown')[0]).toContain('Coins collected referee +1');
    expect(bed.texts('.breakdown .note')).toEqual(['referee +1']);
    expect(bed.get('.breakdown .rows').classList.contains('compact')).toBe(false);
    // Only the rules each team scored with: Orange's summit and coins, Blue's coins
    expect(bed.texts('.breakdown .rule')).toEqual([
      'Reach the summit',
      'Coins collected referee +1',
      'Coins collected',
    ]);

    // The name ends with "…" when it is long (the dot stays outside of it)
    expect(bed.texts('.totals .total-name .ellipsis')).toEqual(['Team Orange', 'Team Blue']);
    expect(bed.texts('.totals .after')).toEqual(['350', '100']);
    expect(bed.texts('.totals .delta')).toEqual(['120 +230', '80 +20']);
    expect(bed.text('.totals-note')).toBe('Team Orange keeps the overall lead by 250');
  });

  it('says who takes the lead, or that the teams are level', async () => {
    await bed.open(ended({ status: 'certified' }, { total: 0 }, { total: 60 }));
    expect(bed.text('h2')).toBe('Team Blue wins the match!');
    expect(bed.text('.totals-note')).toBe('Team Blue takes the overall lead by 20');

    await bed.push(ended({ status: 'certified' }, { total: 0 }, { total: 40 }));
    expect(bed.text('.totals-note')).toBe('Level: both teams have 120 points');
  });

  it('keeps the result on one line with a long team name', async () => {
    const [orange, blue] = screenTeams();
    const name = 'The Incredibly Fantastic Office Rockets!';
    await bed.open({
      ...ended({ status: 'certified' }),
      teams: [{ ...orange, name }, blue],
    });
    const headline = `${name} wins the match!`;
    expect(bed.text('h2')).toBe(headline);
    expect(bed.get('h2').style.fontSize).toBe(`${200 / headline.length}rem`);
    expect(bed.text('.stars .team-label .ellipsis')).toBe(name);
    expect(bed.text('.stars .team-label .tag')).toBe('· stars of the match');

    await bed.push(ended({ status: 'certified' }));
    expect(bed.get('h2').style.fontSize).toBe('4rem');
  });

  it('calls a draw', async () => {
    await bed.open(ended({ status: 'certified' }, {}, { total: 30 }));
    expect(bed.text('h2')).toBe('It’s a draw!');
    expect(bed.get('h2').style.color).toBe('var(--yellow)');
    expect(opacities()).toEqual(['1', '1']);
  });

  it('strikes through the scores of an abandoned match, which does not count', async () => {
    await bed.open(ended({ status: 'abandoned' }));
    expect(bed.text('header .label')).toBe('Friday team building · Match 2 of 3 abandoned');
    expect(bed.text('.chip')).toBe('Abandoned by the referee');
    expect(bed.get('.chip').style.color).toBe('var(--red)');
    expect(bed.text('h2')).toBe('Match abandoned');
    expect(bed.get('.scores').classList.contains('struck')).toBe(true);
    expect(bed.get('main').classList.contains('faded')).toBe(true);
    expect(opacities()).toEqual(['0.35', '0.35']);
    expect(bed.texts('.totals .after')).toEqual(['120', '80']);
    expect(bed.texts('.totals .delta')).toEqual(['120 0', '80 0']);
    expect(bed.text('.totals-note')).toBe(
      'Match 2 does not count. The referee may replay it later.',
    );
  });

  it('shows the two best members of each team who scored', async () => {
    const orange = {
      members: [role('m1', { score: 10 }), role('m2', { score: 40 })],
    };
    await bed.open(ended({ status: 'certified' }, orange, { members: [role('b1'), role('b2')] }));
    expect(bed.texts('.stars > .label')).toEqual(['Team Orange · stars of the match']);
    expect(bed.texts('.stars .name')).toEqual(['Bence', 'Anna']);
    expect(bed.texts('.stars .pill')).toEqual(['+40', '+10']);
    // The stars burn, but the one switched off
    expect(bed.looks()).toEqual({ Bence: null, Anna: { heat: expect.any(Number), burning: true } });
  });

  it('leaves out members without a line in the match', async () => {
    await bed.open(ended({}, { members: [role('m1', { score: 10 })] }, { members: [] }));
    expect(bed.texts('.stars .name')).toEqual(['Anna']);
  });

  it('makes the rows smaller for games with many rules', async () => {
    const rules = Array.from({ length: 8 }, (_, i) => ({
      ...screenMatch().game.rules[1],
      id: `r${i}`,
    }));
    const lines = rules.map((r) => ruleScore(r.id, { counted: 1, points: 10 }));
    const none = rules.map((r) => ruleScore(r.id));
    await bed.open(
      ended({ game: { ...screenMatch().game, rules } }, { rules: lines }, { rules: none }),
    );
    // Each side by the rows it shows: Blue scored with none of them
    expect(bed.texts('.breakdown .rows').length).toBe(2);
    const [orange, blue] = [...bed.element.querySelectorAll('.breakdown .rows')];
    expect(orange.classList.contains('compact')).toBe(true);
    expect(blue.classList.contains('compact')).toBe(false);
    expect(blue.textContent!.trim()).toBe('No points yet');
  });

  it('says what comes next, and after it', async () => {
    const view = ended({ status: 'certified' });
    await bed.open(view);
    expect(bed.text('.up-next .label')).toBe('Up next');
    expect(bed.text('.next-title')).toBe('Match 3 · Quick race · 20 min');
    expect(bed.element.querySelector('.then')).toBeNull();

    await bed.push({
      ...view,
      agenda: [
        agendaMatch('i2', 1, 'done'),
        agendaBreak('b2', 'next'),
        agendaMatch('i3', 2, 'upcoming'),
      ],
    });
    expect(bed.text('.next-title')).toBe('Break · 10 min');
    expect(bed.text('.then')).toBe('then Match 2 · Quick race');

    await bed.push({ ...view, phase: 'allPlayed', agenda: [agendaMatch('i2', 1, 'done')] });
    expect(bed.text('.next-title')).toBe('Final results');
  });

  it('says when the break which started with the certification ends', async () => {
    const view = ended({ status: 'certified', completedAt: at(-10) });
    await bed.open({
      ...view,
      phase: 'break',
      break: { itemId: 'b2', startedAt: at(-10), endsAt: at(590), seconds: 600 },
      agenda: [
        agendaMatch('i2', 1, 'done'),
        agendaBreak('b2', 'running'),
        agendaMatch('i3', 2, 'next'),
      ],
    });
    const time = TestBed.inject(I18n).timeOfDay(at(590));
    expect(bed.text('.next-title')).toBe(`Break · until ${time}`);
    expect(bed.text('.then')).toBe('then Match 2 · Quick race');
  });
});
