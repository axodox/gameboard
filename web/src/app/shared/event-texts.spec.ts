import { TestBed } from '@angular/core/testing';
import { eventView } from '../../testing/views';
import { I18n } from '../core/i18n/i18n';
import { gameMode, itemTitle, minutes } from './event-texts';

describe('event texts', () => {
  let i18n: I18n;
  const [match, pause] = eventView().agenda;
  const game = match.game!;

  beforeEach(() => {
    localStorage.clear();
    i18n = TestBed.inject(I18n);
  });

  it('describes how a game is played', () => {
    expect(gameMode(game, i18n)).toBe('Hot seat · spies · 60 s rounds');
    expect(gameMode({ ...game, spySwapSeconds: 0, hotSeatSeconds: 90.4 }, i18n)).toBe(
      'Hot seat · 90 s rounds',
    );
    expect(gameMode({ ...game, hotSeatSeconds: 0 }, i18n)).toBe('Free play · spies');
    expect(gameMode({ ...game, hotSeatSeconds: 0, spySwapSeconds: 0 }, i18n)).toBe('Teams play together');
  });

  it('names agenda items and lengths', () => {
    expect(itemTitle(match, i18n)).toBe('Match 1 · Quick race');
    expect(itemTitle(pause, i18n)).toBe('Break');
    expect(minutes(1200, i18n)).toBe('20 min');
    expect(minutes(61, i18n)).toBe('2 min');
    i18n.use('hu');
    expect(itemTitle(match, i18n)).toBe(i18n.t('agenda.match', { number: 1, game: 'Quick race' }));
  });
});
