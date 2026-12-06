import { TestBed } from '@angular/core/testing';
import { coins, falls, screenMatch, summit } from '../../testing/screen';
import { rule, ruleScore } from '../../testing/team';
import { RuleView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';
import { breakdown, breakdownSize, isObjective } from './breakdown';

describe('breakdown', () => {
  const rows = (lines: ReturnType<typeof ruleScore>[], rules = [summit, coins, falls]) => {
    const match = screenMatch({ game: { ...screenMatch().game, rules } });
    const team = { ...match.teams[0], rules: lines };
    return breakdown(match, team, TestBed.inject(I18n)).map((row) => [
      row.key,
      row.label,
      row.icon,
      row.count,
      row.points,
      row.tone,
      row.note,
    ]);
  };

  it('lists nothing before the team scored', () => {
    expect(rows([ruleScore('summit'), ruleScore('coins'), ruleScore('falls')])).toEqual([]);
  });

  it('lists only the rules the team scored with, a penalty too', () => {
    const lines = [
      ruleScore('summit'),
      ruleScore('coins'),
      ruleScore('falls', { counted: 1, points: -20 }),
    ];
    expect(rows(lines)).toEqual([['falls', 'Falls', 'minus', '×1', '−20', 'negative', null]]);
  });

  it('checks a reached objective and the first team bonus, with the referee corrections of the actions', () => {
    const lines = [
      ruleScore('summit', { claim: 'approved', points: 300, bonus: 100, isFirst: true }),
      ruleScore('coins', { reported: 3, adjustment: 1, counted: 4, points: 40 }),
      ruleScore('falls', { reported: 2, adjustment: -1, counted: 1, points: -20 }),
    ];
    expect(rows(lines)).toEqual([
      ['summit', 'Reach the summit', 'check', 'Done', '+200', 'normal', null],
      ['summit-first', 'Reach the summit · first team', 'check', 'Bonus', '+100', 'normal', null],
      ['coins', 'Coins collected', 'plus', '×4', '+40', 'normal', 'referee +1'],
      ['falls', 'Falls', 'minus', '×1', '−20', 'negative', 'referee −1'],
    ]);
  });

  it('leaves out the first team bonus the team did not win, and a rejected claim', () => {
    const actions = [ruleScore('coins'), ruleScore('falls')];
    const late = [ruleScore('summit', { claim: 'approved', points: 200 }), ...actions];
    expect(rows(late)).toEqual([
      ['summit', 'Reach the summit', 'check', 'Done', '+200', 'normal', null],
    ]);
    expect(rows([ruleScore('summit', { claim: 'rejected' }), ...actions])).toEqual([]);
  });

  it('keeps an action the referee took back to ×0, whose note says so', () => {
    const lines = [
      ruleScore('summit'),
      ruleScore('coins', { reported: 2, adjustment: -2, counted: 0, points: 0 }),
      ruleScore('falls'),
    ];
    expect(rows(lines)).toEqual([
      ['coins', 'Coins collected', 'plus', '×0', '0', 'normal', 'referee −2'],
    ]);
  });

  it('puts the rows which brought the most points first, a large penalty too', () => {
    const lines = [
      ruleScore('summit', { claim: 'approved', points: 200 }),
      ruleScore('coins', { counted: 3, points: 30 }),
      ruleScore('falls', { counted: 4, points: -80 }),
    ];
    expect(rows(lines).map(([key]) => key)).toEqual(['summit', 'falls', 'coins']);
  });

  it('keeps an objective and its first team bonus together, by the sum of the two', () => {
    // 150 + 100 for the summit, against 200 coins: the objective alone would be smaller
    const summit150 = { ...summit, points: 150 };
    const lines = [
      ruleScore('summit', { claim: 'approved', points: 250, bonus: 100, isFirst: true }),
      ruleScore('coins', { counted: 20, points: 200 }),
      ruleScore('falls', { counted: 11, points: -220 }),
    ];
    expect(
      rows(lines, [summit150, coins, falls]).map(([key, , , , points]) => [key, points]),
    ).toEqual([
      ['summit', '+150'],
      ['summit-first', '+100'],
      ['falls', '−220'],
      ['coins', '+200'],
    ]);
  });

  it("keeps the order of the game's rules for rows with the same points", () => {
    const lines = [
      ruleScore('summit', { claim: 'pending' }),
      ruleScore('coins', { counted: 2, points: 20 }),
      ruleScore('falls', { counted: 1, points: -20 }),
    ];
    expect(rows(lines).map(([key]) => key)).toEqual(['coins', 'falls', 'summit']);
    expect(rows(lines, [falls, coins, summit]).map(([key]) => key)).toEqual([
      'falls',
      'coins',
      'summit',
    ]);
  });

  it('shows a claim waiting for the referee, which does not count yet', () => {
    const finish = rule({ id: 'finish', name: 'Cross the line', type: 'finish', points: 100 });
    expect(rows([ruleScore('finish', { claim: 'pending' })], [finish])).toEqual([
      ['finish', 'Cross the line', 'cross', 'Claimed', '—', 'muted', null],
    ]);
  });

  it('counts the rows a breakdown can have: one per rule and per first team bonus', () => {
    const finish = rule({ id: 'finish', name: 'Cross the line', type: 'finish', points: 100 });
    const size = (rules: RuleView[]) =>
      breakdownSize(screenMatch({ game: { ...screenMatch().game, rules } }));
    expect(size([summit, coins, falls])).toBe(4);
    expect(size([finish, coins])).toBe(2);
    expect(size([])).toBe(0);
  });

  it('tells objectives from actions', () => {
    expect([summit, coins, falls].map(isObjective)).toEqual([true, false, false]);
  });
});
