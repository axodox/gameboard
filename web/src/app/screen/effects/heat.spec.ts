import { ScoreEventView } from '../../core/api/models';
import { at, screenMatch, viewTime } from '../../../testing/screen';
import { blueId, orangeId, rule } from '../../../testing/team';
import { halfLifeSeconds, matchHeat, scoreSize, typicalPoints } from './heat';

describe('heat', () => {
  const teams = [orangeId, blueId];
  let id = 0;
  const score = (seconds: number, points: number, teamId = orangeId): ScoreEventView => ({
    id: `e${++id}`,
    time: at(seconds),
    teamId,
    memberId: null,
    points,
  });
  // The sample game scores 10 (coins) and 200 (summit): a typical score is 10 points
  const heat = (log: ScoreEventView[] | null, seconds = 0) =>
    matchHeat(screenMatch({ log }), teams, viewTime + seconds * 1000);

  it('takes the median of the positive rules as the typical score, the lower of the middle two', () => {
    const game = (points: number[]) => ({
      ...screenMatch().game,
      rules: points.map((p, i) => rule({ id: `r${i}`, points: p })),
    });
    expect(typicalPoints(screenMatch().game)).toBe(10);
    expect(typicalPoints(game([50, -20, 10, 30]))).toBe(30);
    expect(typicalPoints(game([50, 70, 10, 30]))).toBe(30);
    expect(typicalPoints(game([-5]))).toBe(10);
    expect(typicalPoints(game([7]))).toBe(7);
  });

  it('measures a score in typical scores of the game', () => {
    const game = screenMatch().game;
    expect(scoreSize(score(0, 30), game)).toBe(3);
    expect(scoreSize(score(0, -5), game)).toBe(-0.5);
  });

  it('is cold without scores', () => {
    expect(heat([])).toEqual([0, 0]);
    expect(heat(null)).toEqual([0, 0]);
  });

  it('warms up slowly: a typical score is a quarter of the heat at the start of a match', () => {
    expect(heat([score(-1, 10)], -1)).toEqual([0.25, 0]);
  });

  it('halves every half-life without points', () => {
    const [orange] = heat([score(-halfLifeSeconds, 10)]);
    expect(orange).toBeCloseTo(0.125, 6);
    expect(heat([score(-120, 10)])[0]).toBeLessThan(0.01);
  });

  it('builds up during a streak, up to the hottest rate of the match', () => {
    const streak = Array.from({ length: 8 }, (_, i) => score(i - 8, 10));
    const [hot] = heat(streak, -1);
    expect(hot).toBe(1);
    // The other team's equal score is measured against the streak
    const [, blue] = heat([...streak, score(-1, 10, blueId)], -1);
    expect(blue).toBeGreaterThan(0.05);
    expect(blue).toBeLessThan(0.25);
    // The reference stays when the streak cools down
    const [cooled] = heat(streak, halfLifeSeconds - 1);
    expect(cooled).toBeCloseTo(0.5, 6);
  });

  it('takes the points of penalties off, not below zero', () => {
    const [orange] = heat([score(-2, 10), score(-1, -2)], -1);
    expect(orange).toBeLessThan(0.25);
    expect(orange).toBeGreaterThan(0.15);
    expect(heat([score(-2, -2), score(-1, 10)], -1)[0]).toBeCloseTo(0.25, 6);
  });

  it('leaves out scores the device has not reached yet', () => {
    expect(heat([score(-1, 10), score(5, 10)], 0)[0]).toBeLessThan(0.25);
    expect(heat([score(5, 10)], 0)).toEqual([0, 0]);
  });
});
