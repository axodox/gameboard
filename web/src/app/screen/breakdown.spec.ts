import { TestBed } from '@angular/core/testing';
import { coins, falls, screenMatch, summit } from '../../testing/screen';
import { rule, ruleScore } from '../../testing/team';
import { I18n } from '../core/i18n/i18n';
import { breakdown, isObjective } from './breakdown';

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

  it('lists the objectives not reached, and the actions', () => {
    expect(rows([ruleScore('summit'), ruleScore('coins'), ruleScore('falls')])).toEqual([
      ['summit', 'Reach the summit', 'cross', '—', '—', 'muted', null],
      ['summit-first', 'Reach the summit · first team', 'cross', '—', '—', 'muted', null],
      ['coins', 'Coins collected', 'plus', '×0', '0', 'normal', null],
      ['falls', 'Falls', 'minus', '×0', '0', 'negative', null],
    ]);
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

  it('shows a claim waiting for the referee, which does not count yet', () => {
    const finish = rule({ id: 'finish', name: 'Cross the line', type: 'finish', points: 100 });
    expect(rows([ruleScore('finish', { claim: 'pending' })], [finish])).toEqual([
      ['finish', 'Cross the line', 'cross', 'Claimed', '—', 'muted', null],
    ]);
  });

  it('tells objectives from actions', () => {
    expect([summit, coins, falls].map(isObjective)).toEqual([true, false, false]);
  });
});
