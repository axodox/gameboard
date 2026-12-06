import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n';
import { gameDocument, templateDocument } from '../../../testing/admin';
import { duration, gameTags, templateItemSeconds, templateSummary } from './admin-texts';

describe('admin texts', () => {
  let i18n: I18n;

  beforeEach(() => (i18n = TestBed.inject(I18n)));

  it('tags a game with how it is played, its length and its rules', () => {
    expect(gameTags(gameDocument(), i18n)).toEqual([
      'Hot seat · 60 s',
      'Spies',
      '25 min',
      '2 rules',
    ]);
    expect(gameTags(gameDocument({ spySwapInterval: '00:00:00' }), i18n)).toEqual([
      'Hot seat · 60 s',
      '25 min',
      '2 rules',
    ]);
    const free = gameDocument({ hotSeatInterval: '00:00:00', matchLength: '00:20:30' });
    expect(gameTags(free, i18n)).toEqual(['Free play', 'Spies every 3 min', '21 min', '2 rules']);
    const together = gameDocument({
      hotSeatInterval: '00:00:00',
      spySwapInterval: '00:00:00',
      rules: [gameDocument().rules[0], { ...gameDocument().rules[1], isActive: false }],
    });
    expect(gameTags(together, i18n)).toEqual(['Teams play together', '25 min', '1 rule']);
  });

  it('writes lengths in minutes and hours', () => {
    expect(duration(50 * 60, i18n)).toBe('50 min');
    expect(duration(2 * 3600, i18n)).toBe('2 h');
    expect(duration(2 * 3600 + 15 * 60, i18n)).toBe('2 h 15 min');
  });

  it('sums up a template', () => {
    const template = templateDocument();
    expect(template.agenda.map(templateItemSeconds)).toEqual([1500, 600, 1500]);
    expect(templateSummary(template, i18n)).toBe('2 matches · 1 break · about 1 h');
  });
});
