import { gameSummary, parseTimeSpan } from './library';

describe('library', () => {
  it('reads .NET TimeSpan texts as seconds', () => {
    expect(parseTimeSpan('00:20:00')).toBe(1200);
    expect(parseTimeSpan('01:02:03.5')).toBe(3723.5);
    expect(parseTimeSpan('1.02:00:00')).toBe(93_600);
    expect(parseTimeSpan('-00:00:30')).toBe(-30);
    expect(parseTimeSpan('20 min')).toBeNaN();
  });

  it('sums up a game of the library', () => {
    expect(
      gameSummary({
        id: 'g1',
        isActive: true,
        name: 'Quick race',
        description: 'Race to the finish.',
        icon: '🏁',
        matchLength: '00:20:00',
        hotSeatInterval: '00:01:00',
        spySwapInterval: '00:00:00',
      }),
    ).toEqual({
      id: 'g1',
      name: 'Quick race',
      matchSeconds: 1200,
      hotSeatSeconds: 60,
      spySwapSeconds: 0,
    });
  });
});
