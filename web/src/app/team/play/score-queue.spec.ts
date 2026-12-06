import { MockInstance } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { deferred } from '../../../testing/fake-hub';
import { settle, TeamBed, teamEventView } from '../../../testing/team';
import { eventId } from '../../../testing/views';
import { ApiError } from '../../core/api/api-error';
import { DeviceStorage } from '../../core/storage/device-storage';
import { TeamContext } from '../team-context';
import { queueRetryMs, ScoreCommand, ScoreQueue } from './score-queue';

describe('ScoreQueue', () => {
  let bed: TeamBed;
  let context: TeamContext;
  let queue: ScoreQueue;
  let command: MockInstance<TeamContext['command']>;
  const key = `gameboard.team.queue.${eventId}`;
  const stored = () => JSON.parse(localStorage.getItem(key) ?? '[]') as ScoreCommand[];
  const score = { kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e1', memberId: null } as const;

  beforeEach(() => {
    bed = new TeamBed();
    context = bed.context;
    queue = TestBed.inject(ScoreQueue);
    command = vi.spyOn(context, 'command');
  });

  afterEach(() => vi.useRealTimers());

  const open = async (version = 5) => {
    bed.signIn();
    await bed.open(teamEventView({ version }));
  };

  it('sends each kind of tap to its address, in order', async () => {
    command.mockResolvedValue(null);
    await open();
    queue.add(score);
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r2', entryId: 'e2', memberId: 'm1' });
    queue.add({ kind: 'remove', matchId: 'i1', ruleId: 'r1' });
    queue.add({ kind: 'report', matchId: 'i1', ruleId: 'o1', entryId: 'e3' });
    queue.add({ kind: 'cancel', matchId: 'i1', ruleId: 'o1' });
    await settle();
    expect(command.mock.calls.map(([method, path, body]) => [method, path, body])).toEqual([
      ['POST', '/matches/i1/scores', { entryId: 'e1', ruleId: 'r1', memberId: null }],
      ['POST', '/matches/i1/scores', { entryId: 'e2', ruleId: 'r2', memberId: 'm1' }],
      ['POST', '/matches/i1/rules/r1/remove-last', null],
      ['POST', '/matches/i1/claims', { entryId: 'e3', ruleId: 'o1' }],
      ['DELETE', '/matches/i1/claims/o1', null],
    ]);
    // Each tap has its own request id
    expect(new Set(command.mock.calls.map((call) => call[3])).size).toBe(5);
    // Without a revision in the answer, the taps are done at once
    expect(queue.commands()).toEqual([]);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('counts a tap in until the view shows it', async () => {
    const answer = deferred<number | null>();
    command.mockReturnValue(answer.promise);
    await open();
    queue.add(score);
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e2' });
    queue.add({ kind: 'remove', matchId: 'i1', ruleId: 'r1' });
    queue.add({ kind: 'score', matchId: 'other', ruleId: 'r1', entryId: 'e3' });
    queue.add({ kind: 'report', matchId: 'i1', ruleId: 'r1', entryId: 'e4' });
    expect(queue.delta('i1', 'r1')).toBe(1);
    expect(queue.unsent()).toBe(5);
    expect(command).toHaveBeenCalledTimes(1);
    expect(stored().length).toBe(5);

    answer.resolve(300);
    await settle();
    expect(command).toHaveBeenCalledTimes(5);
    expect(queue.unsent()).toBe(0);
    expect(queue.delta('i1', 'r1')).toBe(1);
    await bed.push(teamEventView({ version: 299 }));
    expect(queue.delta('i1', 'r1')).toBe(1);
    await bed.push(teamEventView({ version: 300 }));
    expect(queue.commands()).toEqual([]);
    expect(queue.delta('i1', 'r1')).toBe(0);
  });

  it('drops a tap the view already shows when the answer comes', async () => {
    command.mockResolvedValue(3);
    await open(5);
    queue.add(score);
    await settle();
    expect(queue.commands()).toEqual([]);
  });

  it('tells what the last report tap did', async () => {
    command.mockReturnValue(new Promise(() => undefined));
    await open();
    expect(queue.claim('i1', 'o1')).toBeNull();
    queue.add({ kind: 'report', matchId: 'i1', ruleId: 'o1', entryId: 'e1' });
    expect(queue.claim('i1', 'o1')).toBe('reported');
    queue.add(score);
    expect(queue.claim('i1', 'o1')).toBe('reported');
    queue.add({ kind: 'cancel', matchId: 'i1', ruleId: 'o1' });
    expect(queue.claim('i1', 'o1')).toBe('cancelled');
  });

  it('keeps the taps of a phone without a session', async () => {
    command.mockResolvedValue(null);
    await bed.open(teamEventView());
    queue.add(score);
    await settle();
    expect(command).not.toHaveBeenCalled();
    expect(queue.unsent()).toBe(1);
  });

  it('keeps a tap without a connection and sends it again with the same request id', async () => {
    command.mockRejectedValueOnce(new ApiError(0, null)).mockResolvedValue(null);
    await open();
    vi.useFakeTimers();
    queue.add(score);
    await vi.advanceTimersByTimeAsync(0);
    expect(command).toHaveBeenCalledTimes(1);
    expect(queue.unsent()).toBe(1);
    expect(stored()[0].entryId).toBe('e1');
    await vi.advanceTimersByTimeAsync(queueRetryMs - 1);
    expect(command).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(command).toHaveBeenCalledTimes(2);
    expect(command.mock.calls[1][3]).toBe(command.mock.calls[0][3]);
    expect(queue.commands()).toEqual([]);
  });

  it('sends what waits as soon as the connection is back', async () => {
    command.mockRejectedValueOnce(new ApiError(0, null)).mockResolvedValue(null);
    await open();
    queue.add(score);
    await settle();
    expect(queue.unsent()).toBe(1);
    bed.hubs.last.close();
    await settle();
    expect(context.live.state()).toBe('reconnecting');
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(context.live.state()).toBe('connected');
    expect(command).toHaveBeenCalledTimes(2);
    expect(queue.commands()).toEqual([]);
  });

  it('drops refused taps and counts them until the team saw the notice', async () => {
    command
      .mockRejectedValueOnce(new ApiError(400, { status: 400, code: 'score.limitReached' }))
      .mockRejectedValueOnce(new ApiError(400, { status: 400, code: 'score.matchOver' }))
      .mockReturnValue(new Promise(() => undefined));
    await open();
    expect(queue.refused()).toBeNull();
    queue.add(score);
    await settle();
    expect(queue.commands()).toEqual([]);
    expect(queue.refused()).toEqual({ count: 1, reason: 'the limit of this action was reached.' });
    // A new tap does not hide it: the team may not have seen it yet
    queue.add(score);
    await settle();
    expect(queue.refused()).toEqual({ count: 2, reason: 'the match was already over.' });
    queue.dismiss();
    expect(queue.refused()).toBeNull();
  });

  it('stops sending when the session ended, and keeps the taps for the popup to count', async () => {
    command.mockRejectedValue(new ApiError(401, { status: 401, code: 'session.revoked' }));
    await open();
    queue.add(score);
    queue.add(score);
    await settle();
    expect(command).toHaveBeenCalledTimes(1);
    expect(queue.unsent()).toBe(2);
    expect(queue.refused()).toBeNull();
    queue.clear();
    expect(queue.commands()).toEqual([]);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('adds up the points of the waiting taps', async () => {
    command.mockReturnValue(new Promise(() => undefined));
    await open();
    const rules = [
      { id: 'r1', points: 10 },
      { id: 'r2', points: -20 },
    ];
    expect(queue.points('i1', rules)).toBe(0);
    queue.add(score);
    queue.add(score);
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r2', entryId: 'e2' });
    queue.add({ kind: 'score', matchId: 'other', ruleId: 'r1', entryId: 'e3' });
    expect(queue.points('i1', rules)).toBe(0);
    queue.add({ kind: 'remove', matchId: 'i1', ruleId: 'r2' });
    expect(queue.points('i1', rules)).toBe(20);
  });

  it('loads the taps a reload left, without the answered ones', async () => {
    const storage = TestBed.inject(DeviceStorage);
    storage.set(
      key,
      JSON.stringify([
        { ...score, id: 'a' },
        { ...score, id: 'b', shownIn: 4 },
      ]),
    );
    command.mockReturnValue(new Promise(() => undefined));
    await open();
    expect(queue.commands().map((c) => c.id)).toEqual(['a']);
    expect(command).toHaveBeenCalledWith('POST', '/matches/i1/scores', expect.anything(), 'a');
  });

  it('sends the taps a reload left before the first view, and keeps them until it shows them', async () => {
    localStorage.setItem(key, JSON.stringify([{ ...score, id: 'a' }]));
    command.mockResolvedValue(7);
    bed.signIn();
    bed.context.open(eventId);
    await settle();
    expect(command).toHaveBeenCalledTimes(1);
    expect(queue.commands()).toEqual([{ ...score, id: 'a', shownIn: 7 }]);
    bed.hubs.last.connect(teamEventView({ version: 7 }));
    await settle();
    expect(queue.commands()).toEqual([]);
  });

  it('starts empty when the stored taps cannot be read', async () => {
    localStorage.setItem(key, '{broken');
    await open();
    expect(queue.commands()).toEqual([]);
  });

  it('clears the waiting taps and the retry', async () => {
    command.mockRejectedValue(new ApiError(0, null));
    await open();
    vi.useFakeTimers();
    queue.add(score);
    await vi.advanceTimersByTimeAsync(0);
    queue.clear();
    await vi.advanceTimersByTimeAsync(queueRetryMs);
    expect(command).toHaveBeenCalledTimes(1);
    expect(queue.commands()).toEqual([]);
  });
});
