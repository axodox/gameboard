import { agendaBreak, agendaMatch } from '../../../testing/referee';
import {
  at,
  members,
  ScreenBed,
  screenMatch,
  screenTeams,
  screenView,
} from '../../../testing/screen';
import { role, rule, ruleScore } from '../../../testing/team';
import { MatchView, TeamMatchView } from '../../core/api/models';

describe('Scoreboard', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  /** Match 2 with `changes` of each team's line (Orange first). */
  const withTeams = (
    orange: Partial<TeamMatchView>,
    blue: Partial<TeamMatchView>,
    overrides: Partial<MatchView> = {},
  ) => {
    const match = screenMatch(overrides);
    return {
      ...match,
      teams: [
        { ...match.teams[0], ...orange },
        { ...match.teams[1], ...blue },
      ],
    };
  };
  const panel = (index: number) => bed.element.querySelectorAll<HTMLElement>('.panel')[index];
  const tags = (index: number) =>
    [...panel(index).querySelectorAll('app-screen-member')].map((member) =>
      [...member.querySelectorAll('.tags span')]
        .map((tag) => tag.textContent!.trim())
        .join(' ')
        .trim(),
    );

  it('shows the match, its clock between the event totals, and what comes next', async () => {
    await bed.open(screenView());
    expect(bed.text('header .title .label')).toBe('Friday team building · Match 2 of 3');
    expect(bed.text('h1')).toBe('Quick race');
    expect(bed.texts('.total .num')).toEqual(['120', '80']);
    expect(bed.text('.time .label')).toBe('Match time remaining');
    expect(bed.text('.time .num')).toBe('10:00');
    expect(bed.get('.time .num').classList.contains('last-minute')).toBe(false);
    expect(bed.text('.coming .next')).toBe('Match 3 · Quick race');
    expect(bed.text('.coming .length')).toBe('20 min');
    expect(bed.element.querySelector('.coming .later')).toBeNull();
  });

  it('counts down, red in the last minute, and says when the match is in overtime', async () => {
    await bed.open(screenView({ match: screenMatch({ endsAt: at(61) }) }));
    expect(bed.text('.time .num')).toBe('1:01');
    await bed.later(1000);
    expect(bed.text('.time .num')).toBe('1:00');
    expect(bed.get('.time .num').classList.contains('last-minute')).toBe(true);

    await bed.push(
      screenView({ match: screenMatch({ endsAt: null, timeLeftSeconds: 0, isOvertime: true }) }),
    );
    expect(bed.text('.time .label')).toBe('Overtime');
    expect(bed.text('.time .num')).toBe('0:00');
  });

  it('lists the next two items, or the final results after the last match', async () => {
    const agenda = [
      agendaMatch('i2', 1, 'running'),
      agendaBreak('b1', 'next'),
      agendaMatch('i3', 2, 'upcoming'),
    ];
    await bed.open(screenView({ agenda }));
    expect(bed.text('.coming .next')).toBe('Break');
    expect(bed.text('.coming .length')).toBe('10 min');
    expect(bed.text('.coming .later')).toBe('Match 2 · Quick race');

    await bed.push(
      screenView({ agenda: [agendaMatch('i1', 1, 'done'), agendaMatch('i2', 2, 'running')] }),
    );
    expect(bed.text('.coming .next')).toBe('Final results');
  });

  it('shows a mirrored panel for each team: the match score, the score before and the breakdown', async () => {
    await bed.open(screenView());
    expect(bed.texts('.panel h2')).toEqual(['Team Orange', 'Team Blue']);
    expect(panel(0).getAttribute('aria-label')).toBe('Team Orange');
    expect(panel(1).classList.contains('mirrored')).toBe(true);
    expect(panel(0).style.getPropertyValue('--team')).toBe('#FF8A3D');
    expect(bed.texts('.panel .match')).toEqual(['30', '20']);
    expect(bed.texts('.panel .before .num')).toEqual(['120', '80']);
    // Only the rules the team scored with
    expect(bed.rows('.panel:first-child .row')).toEqual(['+ Coins collected ×3 +30']);
    expect(panel(0).querySelector('.rows')!.className).toBe('rows');
  });

  it("lists each team's own scored rules, the most points first, and \"No points yet\" before any", async () => {
    const none = [ruleScore('summit'), ruleScore('coins'), ruleScore('falls')];
    await bed.open(screenView({ match: withTeams({ rules: none, total: 0 }, { rules: none, total: 0 }) }));
    expect(bed.texts('.panel .row')).toEqual(['No points yet', 'No points yet']);
    expect(bed.element.querySelectorAll('.row.empty')).toHaveLength(2);

    // Blue reaches the summit first and falls; Orange claims it, the referee did not decide yet
    const match = withTeams(
      { rules: [ruleScore('summit', { claim: 'pending' }), ruleScore('coins'), ruleScore('falls')] },
      {
        rules: [
          ruleScore('summit', { claim: 'approved', points: 300, bonus: 100, isFirst: true }),
          ruleScore('coins'),
          ruleScore('falls', { counted: 1, points: -20 }),
        ],
      },
    );
    await bed.push(screenView({ match }));
    expect(bed.rows('.panel:first-child .row')).toEqual(['Reach the summit Claimed —']);
    expect(bed.rows('.panel:last-child .row')).toEqual([
      'Reach the summit Done +200',
      'Reach the summit · first team Bonus +100',
      '− Falls ×1 −20',
    ]);
    expect(bed.element.querySelector('.row.empty')).toBeNull();
    // The rows keep the size worked out for every row of the game, so they do not shrink as rows appear
    expect(panel(0).querySelector('.rows')!.className).toBe('rows');
  });

  it('makes the rows smaller for games with many rules', async () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => rule({ id: `r${i}`, name: `Rule ${i}` }));
    const view = (count: number) => {
      const rules = many(count);
      const match = screenMatch({ game: { ...screenMatch().game, rules } });
      const lines = rules.map((r) => ruleScore(r.id));
      return screenView({
        match: { ...match, teams: match.teams.map((line) => ({ ...line, rules: lines })) },
      });
    };
    await bed.open(view(8));
    // Sized for the rows the game can have, also before any of them shows
    expect(panel(0).querySelector('.rows')!.className).toBe('rows compact');
    expect(bed.texts('.panel .row')).toEqual(['No points yet', 'No points yet']);
    await bed.push(view(11));
    expect(panel(0).querySelector('.rows')!.className).toBe('rows tiny');
  });

  it('shows the members with their scores and roles in the hot seat order', async () => {
    await bed.open(screenView());
    expect(bed.texts('.crew-head .label')).toEqual(['Hot seat order', 'Hot seat order']);
    expect(bed.texts('.panel .name')).toEqual(['Anna', 'Bence', 'Csaba', 'Dóra']);
    expect(bed.texts('.panel .pill')).toEqual(['+30', '+20']);
    expect(tags(0)).toEqual(['Playing → spy', 'Switched off']);
    expect(tags(1)).toEqual(['Spying → play', 'Next player']);
    // The best score of the match glows the most, spies at half
    const rings = [...bed.element.querySelectorAll<HTMLElement>('.ring')].map(
      (ring) => ring.style.boxShadow,
    );
    expect(rings[0]).toContain(', 0 0 1.5rem');
    expect(rings[2]).toContain(', 0 0 0.83');
    expect(panel(0).querySelector('.ring')!.classList.contains('spy')).toBe(false);
    expect(panel(1).querySelector('.ring')!.classList.contains('spy')).toBe(true);
    // The effects burn the members as hot as they glow
    const looks = bed.looks();
    expect(looks['Anna']).toEqual({ heat: 1, burning: true });
    expect(looks['Bence']).toBeNull();
    expect(looks['Csaba']!.burning).toBe(true);
  });

  it('shows the other roles, and members without one yet', async () => {
    const match = withTeams(
      { members: [role('m1', { role: 'playerAndSpy' }), role('m2', { next: 'spy' })] },
      { members: [role('b1', { role: 'playing' })] },
    );
    await bed.open(screenView({ match }));
    expect(tags(0)).toEqual(['Player / spy', 'Next spy']);
    // Dóra joined after the view was made
    expect(tags(1)).toEqual(['Playing', '']);
    // Nobody scored yet: no glow from the scores
    expect(bed.texts('.panel .pill')).toEqual([]);
  });

  it('shows the members of a free play match, and the countdown of their spy swaps', async () => {
    const game = { ...screenMatch().game, hotSeatSeconds: 0, spySwapSeconds: 120 };
    const match = withTeams({ spySwapAt: at(90) }, { spySwapAt: null }, { game, round: null });
    await bed.open(screenView({ match }));
    expect(bed.texts('.crew-head .label')).toEqual(['Members', 'Members']);
    expect(bed.texts('.spy-swap')).toEqual(['Spy swap in 1:30']);
    expect(bed.element.querySelector('.round')).toBeNull();

    // Without spies there is no swap
    await bed.push(
      screenView({
        match: withTeams(
          { spySwapAt: at(90) },
          {},
          { game: { ...game, spySwapSeconds: 0 }, round: null },
        ),
      }),
    );
    expect(bed.texts('.spy-swap')).toEqual([]);
  });

  it('gives the members of the larger team the room they need', async () => {
    await bed.open(screenView());
    // Two members: 2 × 6.5 + 1 + 7
    expect(bed.get('main').style.getPropertyValue('--needed')).toBe('21rem');
    expect(bed.get('.members').style.zoom).toBe('1');
  });

  /** A match of `rows` actions (one breakdown row each) between two teams of `count` members. */
  const large = (count: number, rows: number, hotSeat = true) => {
    const rules = Array.from({ length: rows }, (_, i) => rule({ id: `r${i}`, name: `Rule ${i}` }));
    const lines = rules.map((r) => ruleScore(r.id));
    const match = screenMatch({
      game: { ...screenMatch().game, rules, hotSeatSeconds: hotSeat ? 60 : 0 },
      round: hotSeat ? screenMatch().round : null,
    });
    const [orange, blue] = screenTeams();
    return screenView({
      teams: [
        { ...orange, members: members(count, 'Orange') },
        { ...blue, members: members(count, 'Blue') },
      ],
      match: { ...match, teams: match.teams.map((line) => ({ ...line, rules: lines })) },
    });
  };
  const layout = () => ({
    zoom: bed.get('.members').style.zoom,
    rows: panel(0).querySelector('.rows')!.className,
    needed: bed.get('main').style.getPropertyValue('--needed'),
  });

  it('makes the members of large teams smaller, so they fit below the breakdown', async () => {
    // 16:9: eight members do not fit a row at full size, and two rows leave no room for the breakdown
    bed.screen(1920, 1080);
    await bed.open(large(8, 8));
    expect(layout()).toEqual({ zoom: '0.8', rows: 'rows compact', needed: '54.2rem' });
    expect(bed.texts('.panel:last-child .name')[0]).toBe('Blue 1');
  });

  it('keeps the members large where the screen has the room', async () => {
    // 4:3: the extra height takes the second row of members
    bed.screen(1600, 1200);
    await bed.open(large(8, 8));
    expect(layout()).toEqual({ zoom: '1', rows: 'rows compact', needed: '58.5rem' });
  });

  it('makes the rows smaller first, when that is enough for the members', async () => {
    bed.screen(1920, 1080);
    await bed.open(large(7, 10));
    expect(layout()).toEqual({ zoom: '1', rows: 'rows tiny', needed: '58.5rem' });
  });

  it('has more room for the members without the hot seat round', async () => {
    bed.screen(1920, 1080);
    await bed.open(large(8, 8, false));
    expect(layout()).toEqual({ zoom: '1', rows: 'rows compact', needed: '58.5rem' });
  });

  it('takes the smallest sizes when nothing else fits', async () => {
    bed.screen(1920, 1080);
    await bed.open(large(40, 20));
    expect(layout().zoom).toBe('0.5');
    expect(layout().rows).toBe('rows tiny');
  });

  it('counts down the hot seat round, filling the bar from both sides', async () => {
    await bed.open(screenView());
    expect(bed.get('.round').getAttribute('aria-label')).toBe('Hot seat · round 3');
    expect(bed.text('.round .label')).toBe('Hot seat · round 3');
    expect(bed.text('.countdown')).toBe('0:45');
    expect(bed.get('.countdown').classList.contains('ending')).toBe(false);
    expect(bed.get('.fill.left').style.width).toBe('12.5%');
    expect(bed.get('.fill.right').style.background).toBe('rgb(61, 165, 255)');

    await bed.later(35_000);
    expect(bed.text('.countdown')).toBe('0:10');
    expect(bed.get('.countdown').classList.contains('ending')).toBe(true);
  });

  it('says when a break comes after the round, and waits with a round which has not started', async () => {
    const pause = { startAt: at(45), endAt: at(345), seconds: 300 };
    await bed.open(
      screenView({
        match: screenMatch({ queuedPause: pause, round: { number: 1, seconds: 60, endsAt: null } }),
      }),
    );
    expect(bed.text('.round .label')).toBe('Hot seat · round 1 · break after this round');
    expect(bed.text('.countdown')).toBe('1:00');
    expect(bed.get('.fill.left').style.width).toBe('0%');
  });

  it('ticks through the last ten seconds of a round and gongs at its end', async () => {
    bed.audio!.state = 'running';
    await bed.open(
      screenView({ match: screenMatch({ round: { number: 3, seconds: 60, endsAt: at(1.5) } }) }),
    );
    // A tick in each of the last seconds, then the five partials of the gong
    expect(bed.audio!.oscillators.map((o) => o.frequency.value)).toEqual([1800]);
    await bed.later(1000);
    expect(bed.audio!.oscillators.map((o) => o.frequency.value)).toEqual([1800, 1800]);
    await bed.later(1000);
    expect(bed.audio!.oscillators.length).toBe(2 + 5);
  });

  it('gongs when a queued break starts at the end of the round, before the countdown reached zero', async () => {
    bed.audio!.state = 'running';
    await bed.open(
      screenView({ match: screenMatch({ round: { number: 3, seconds: 60, endsAt: at(0.6) } }) }),
    );
    expect(bed.audio!.oscillators.length).toBe(1);
    const pause = { startAt: at(0), endAt: at(300), seconds: 300 };
    await bed.push(
      screenView({
        phase: 'matchPaused',
        match: screenMatch({ status: 'paused', pause, endsAt: null, timeLeftSeconds: 540 }),
      }),
    );
    expect(bed.element.querySelector('app-scoreboard')).toBeNull();
    expect(bed.audio!.oscillators.length).toBe(1 + 5);
  });

  it('puts the teams on their sides in the order of the event, whatever the order of the match', async () => {
    const match = screenMatch();
    await bed.open(screenView({ match: { ...match, teams: [match.teams[1], match.teams[0]] } }));
    expect(bed.texts('.panel .match')).toEqual(['30', '20']);
  });

  it('shows the scoreboard in Hungarian', async () => {
    bed.language('hu');
    await bed.open(screenView());
    expect(bed.text('header .title .label')).toBe('Friday team building · 2. meccs (3 közül)');
    expect(bed.text('.round .label')).toBe('Hot seat · 3. kör');
  });
});
