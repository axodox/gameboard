import { EventView, ScoreEventView } from '../../core/api/models';
import { at, screenMatch, screenView, viewTime } from '../../../testing/screen';
import { blueId, orangeId } from '../../../testing/team';
import { eventView } from '../../../testing/views';
import { lightRgb, rgb } from './particles';
import { effectSides, ScoreFeed } from './scene';

describe('scene', () => {
  const heats = (kind: Parameters<typeof effectSides>[0], view: EventView) =>
    effectSides(kind, view, viewTime).map((side) => side.heat);
  const grey = rgb('#7D8594');

  it('lets ash drift in the teams’ colors before the event, grey for a side still free', () => {
    const [orange, free] = effectSides('start', eventView(), viewTime);
    expect(orange).toEqual({
      color: rgb('#FF8A3D'),
      ash: lightRgb(rgb('#FF8A3D'), 0.5),
      heat: 0.04,
    });
    expect(free.color).toEqual(rgb('#262D3B'));
  });

  it('follows the teams’ heat on the scoreboard', () => {
    expect(heats('scoreboard', screenView())).toEqual([0, 0]);
    const log: ScoreEventView[] = [
      { id: 'e1', time: at(-1), teamId: blueId, memberId: 'b1', points: 10 },
    ];
    const [orange, blue] = effectSides(
      'scoreboard',
      screenView({ match: screenMatch({ log }) }),
      viewTime,
    );
    expect(orange.heat).toBe(0);
    expect(blue.heat).toBeGreaterThan(0.2);
    expect(blue.ash).toEqual(grey);
  });

  it('burns calmly in a break, for the winner at the end of a match and of the event', () => {
    expect(heats('break', screenView())).toEqual([0.03, 0.03]);
    const ended = (status: 'ended' | 'abandoned' | 'certified', blueTotal = 20) =>
      screenView({
        match: screenMatch({
          status,
          teams: screenMatch().teams.map((line) =>
            line.teamId === blueId ? { ...line, total: blueTotal } : line,
          ),
        }),
      });
    expect(heats('matchEnd', ended('ended'))).toEqual([0.3, 0.3]);
    expect(heats('matchEnd', ended('abandoned'))).toEqual([0.02, 0.02]);
    expect(heats('matchEnd', ended('certified'))).toEqual([1, 0.2]);
    expect(heats('matchEnd', ended('certified', 30))).toEqual([0.7, 0.7]);
    expect(heats('results', screenView({ winners: null }))).toEqual([0.35, 0.35]);
    expect(heats('results', screenView({ winners: [blueId] }))).toEqual([0.25, 1]);
    expect(heats('results', screenView({ winners: [orangeId, blueId] }))).toEqual([0.7, 0.7]);
  });

  describe('ScoreFeed', () => {
    const event = (
      id: string,
      seconds: number,
      teamId = orangeId,
      points = 10,
    ): ScoreEventView => ({
      id,
      time: at(seconds),
      teamId,
      memberId: teamId === orangeId ? 'm1' : null,
      points,
    });
    const board = (log: ScoreEventView[] | null, itemId = 'i2') =>
      screenView({ match: screenMatch({ itemId, log }) });

    it('bursts the score events which arrive while the scoreboard is on', () => {
      const feed = new ScoreFeed();
      // The events already there when the screen opens are not new
      expect(feed.take('scoreboard', board([event('e1', -5)]), viewTime)).toEqual([]);
      const log = [
        event('e1', -5),
        event('e2', -1),
        event('e3', 0, blueId, -20),
        event('e4', 0, orangeId, 200),
      ];
      expect(feed.take('scoreboard', board(log), viewTime)).toEqual([
        { side: 0, memberId: 'm1', size: 1 },
        { side: 1, memberId: null, size: -2 },
        { side: 0, memberId: 'm1', size: 20 },
      ]);
      expect(feed.take('scoreboard', board(log), viewTime)).toEqual([]);
    });

    it('does not burst events which arrive late, nor outside the scoreboard', () => {
      const feed = new ScoreFeed();
      feed.take('scoreboard', board([]), viewTime);
      // A screen catching up after a while
      expect(feed.take('scoreboard', board([event('e1', -11)]), viewTime)).toEqual([]);
      expect(feed.take('matchEnd', board([event('e1', -11), event('e2', 0)]), viewTime)).toEqual(
        [],
      );
      expect(feed.take(null, null, viewTime)).toEqual([]);
      // Back on the scoreboard (a break in the match ended): what happened meanwhile is not new
      expect(feed.take('scoreboard', board([event('e1', -11), event('e2', 0)]), viewTime)).toEqual(
        [],
      );
    });

    it('starts over with each match', () => {
      const feed = new ScoreFeed();
      feed.take('scoreboard', board([]), viewTime);
      expect(feed.take('scoreboard', board([event('x1', 0)], 'i3'), viewTime)).toEqual([]);
      expect(
        feed.take('scoreboard', board([event('x1', 0), event('x2', 0)], 'i3'), viewTime),
      ).toHaveLength(1);
      // A view without a log (not the screen's) has no events
      expect(feed.take('scoreboard', board(null, 'i4'), viewTime)).toEqual([]);
      expect(feed.take('scoreboard', board(null, 'i4'), viewTime)).toEqual([]);
    });
  });
});
