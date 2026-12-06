import { TestBed } from '@angular/core/testing';
import { FakeHub, FakeHubs } from '../../../testing/fake-hub';
import { eventId, eventView } from '../../../testing/views';
import { HUB_FACTORY } from './hub';
import {
  isNewer,
  joinTimeoutMs,
  LiveConnection,
  lookAgainMs,
  reconnectDelay,
} from './live-connection';

describe('LiveConnection', () => {
  let hubs: FakeHubs;
  let live: LiveConnection;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T17:00:00Z'));
    hubs = new FakeHubs();
    TestBed.configureTestingModule({
      providers: [LiveConnection, { provide: HUB_FACTORY, useValue: hubs.factory }],
    });
    live = TestBed.inject(LiveConnection);
  });

  afterEach(() => vi.useRealTimers());

  /** Lets the pending promises of the connection run. */
  const flush = () => vi.advanceTimersByTimeAsync(0);

  async function connected(view = eventView()): Promise<FakeHub> {
    live.start(eventId, 'screen');
    hubs.last.connect(view);
    await flush();
    return hubs.last;
  }

  it('joins the event in the view of the role and keeps the view', async () => {
    live.start(eventId, 'team', 'token');
    expect(live.state()).toBe('connecting');
    const hub = hubs.last;
    expect(hub.token).toBe('token');

    hub.connect(eventView({ role: 'team' }));
    await flush();
    expect(hub.joins).toEqual([['Join', eventId, 'team']]);
    expect(live.state()).toBe('connected');
    expect(live.view()?.role).toBe('team');
    expect(live.attempt()).toBe(0);
    expect(live.retryIn()).toBeNull();
    expect(live.endedCode()).toBeNull();
  });

  it('starts without a token for the public view', async () => {
    live.start(eventId, 'screen');
    expect(hubs.last.token).toBeNull();
  });

  it('keeps the newest view whatever order they arrive in', async () => {
    const hub = await connected(eventView({ version: 5, serverTime: '2026-12-06T17:00:00Z' }));

    hub.push('view', eventView({ version: 4, name: 'older' }));
    expect(live.view()?.version).toBe(5);
    hub.push(
      'view',
      eventView({ version: 5, serverTime: '2026-12-06T17:00:01Z', name: 'same version, later' }),
    );
    expect(live.view()?.name).toBe('same version, later');
    hub.push(
      'view',
      eventView({ version: 5, serverTime: '2026-12-06T16:59:59Z', name: 'same version, earlier' }),
    );
    expect(live.view()?.name).toBe('same version, later');
    hub.push('view', eventView({ version: 6, serverTime: '2026-12-06T16:00:00Z', name: 'newer' }));
    expect(live.view()?.name).toBe('newer');
  });

  it('keeps a view pushed while joining when it is newer than the snapshot', async () => {
    live.start(eventId, 'screen');
    const hub = hubs.last;
    hub.started.resolve();
    await flush();
    hub.push('view', eventView({ version: 3, name: 'pushed' }));
    hub.joined.resolve({ view: eventView({ version: 2, name: 'snapshot' }), error: null });
    await flush();
    expect(live.view()?.name).toBe('pushed');
  });

  it('counts down with the clock of the server', async () => {
    await connected(eventView({ serverTime: '2026-12-06T17:00:30Z' }));
    expect(live.serverNow()).toBe(Date.parse('2026-12-06T17:00:30Z'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(live.serverNow()).toBe(Date.parse('2026-12-06T17:00:31Z'));
  });

  it('reconnects with growing waits and resyncs with a new snapshot', async () => {
    const hub = await connected(eventView({ version: 7 }));
    hub.close();
    expect(hub.stopped).toBe(true);
    expect(live.state()).toBe('reconnecting');
    expect(live.attempt()).toBe(1);
    expect(live.retryIn()).toBe(1);
    expect(live.view()?.version).toBe(7);

    await vi.advanceTimersByTimeAsync(1000);
    expect(hubs.made.length).toBe(2);
    expect(live.retryIn()).toBeNull();
    expect(live.state()).toBe('reconnecting');
    hubs.last.started.reject(new Error('offline'));
    await flush();
    expect(live.attempt()).toBe(2);
    expect(live.retryIn()).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(live.retryIn()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);

    // The server restarted: its versions start over, the snapshot of the new connection replaces the old view
    hubs.last.connect(eventView({ version: 1, name: 'after restart' }));
    await flush();
    expect(live.state()).toBe('connected');
    expect(live.attempt()).toBe(0);
    expect(live.view()?.name).toBe('after restart');
  });

  it('waits 1, 2, 4, 8 seconds, then every 10 seconds', () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(reconnectDelay)).toEqual([
      1000, 2000, 4000, 8000, 10000, 10000, 10000,
    ]);
  });

  it('retries when the first connection of the page fails, also when joining fails', async () => {
    live.start(eventId, 'screen');
    hubs.last.started.resolve();
    hubs.last.joined.reject(new Error('connection closed'));
    await flush();
    expect(live.state()).toBe('reconnecting');
    expect(live.attempt()).toBe(1);
  });

  it('tries at once when the phone is back online or unlocked', async () => {
    const hub = await connected();
    hub.close();
    window.dispatchEvent(new Event('online'));
    expect(hubs.made.length).toBe(2);
    hubs.last.started.reject(new Error('offline'));
    await flush();

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hubs.made.length).toBe(2);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hubs.made.length).toBe(3);

    // Unlocked while an attempt is running: nothing more
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hubs.made.length).toBe(3);
  });

  it('back online, gives up the attempt made while offline and starts over with short waits', async () => {
    const hub = await connected();
    hub.close();
    // Offline for a while: the waits grew to 8 s
    for (let attempt = 1; attempt <= 3; attempt++) {
      await vi.advanceTimersByTimeAsync(reconnectDelay(attempt));
      hubs.last.started.reject(new Error('offline'));
      await flush();
    }
    expect(live.attempt()).toBe(4);
    expect(live.retryIn()).toBe(8);
    await vi.advanceTimersByTimeAsync(8000);
    const doomed = hubs.last;

    // Back online while that attempt runs: a new one starts at once
    window.dispatchEvent(new Event('online'));
    expect(doomed.stopped).toBe(true);
    expect(hubs.made.length).toBe(6);
    expect(live.state()).toBe('reconnecting');
    expect(live.attempt()).toBe(4);
    doomed.started.reject(new Error('offline'));
    await flush();
    expect(live.retryIn()).toBeNull();

    // The Wi-Fi is not quite there yet: the next try comes after 1 s, not 10 s
    hubs.last.started.reject(new Error('offline'));
    await flush();
    expect(live.attempt()).toBe(5);
    expect(live.retryIn()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    hubs.last.connect(eventView());
    await flush();
    expect(live.state()).toBe('connected');

    // The waits start short again after the next loss
    hubs.last.close();
    expect(live.retryIn()).toBe(1);
  });

  it('back online during the first connection, gives up the attempt made while offline', async () => {
    live.start(eventId, 'screen');
    const doomed = hubs.last;
    expect(live.state()).toBe('connecting');

    window.dispatchEvent(new Event('online'));
    expect(doomed.stopped).toBe(true);
    expect(hubs.made.length).toBe(2);
    expect(live.state()).toBe('connecting');
    doomed.started.reject(new Error('offline'));
    await flush();
    expect(live.state()).toBe('connecting');

    hubs.last.connect(eventView());
    await flush();
    expect(live.state()).toBe('connected');
  });

  it('online while connected or ended changes nothing', async () => {
    await connected();
    window.dispatchEvent(new Event('online'));
    expect(hubs.made.length).toBe(1);
    live.end('session.revoked');
    window.dispatchEvent(new Event('online'));
    expect(hubs.made.length).toBe(1);
  });

  it('starts over at once when the phone goes offline', async () => {
    window.dispatchEvent(new Event('offline'));
    live.start(eventId, 'screen');
    window.dispatchEvent(new Event('offline'));
    expect(live.state()).toBe('connecting');

    hubs.last.connect(eventView());
    await flush();
    window.dispatchEvent(new Event('offline'));
    expect(live.state()).toBe('reconnecting');
    expect(hubs.made[0].stopped).toBe(true);
  });

  it('does nothing on retryNow while connected', async () => {
    await connected();
    live.retryNow();
    expect(hubs.made.length).toBe(1);
  });

  it('ends for good when the join is refused', async () => {
    live.start(eventId, 'team', 'old token');
    const hub = hubs.last;
    hub.started.resolve();
    hub.joined.resolve({ view: null, error: 'session.revoked' });
    await flush();
    expect(live.state()).toBe('ended');
    expect(live.endedCode()).toBe('session.revoked');
    expect(hub.stopped).toBe(true);

    // The server drops the connection afterwards: no reconnect
    hub.close();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hubs.made.length).toBe(1);
    expect(live.state()).toBe('ended');
  });

  it('ends for good when the server says so', async () => {
    const hub = await connected();
    hub.push('ended', 'event.notFound');
    expect(live.state()).toBe('ended');
    expect(live.endedCode()).toBe('event.notFound');
  });

  it('gives up an attempt which gets no answer, and tries again', async () => {
    live.start(eventId, 'screen');
    const silent = hubs.last;
    silent.started.resolve();
    await vi.advanceTimersByTimeAsync(joinTimeoutMs - 1);
    expect(live.state()).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1);
    expect(live.state()).toBe('reconnecting');
    expect(live.attempt()).toBe(1);
    expect(live.retryIn()).toBe(1);
    expect(silent.stopped).toBe(true);

    // Its late answer is ignored, the next attempt goes on
    silent.joined.resolve({ view: eventView({ name: 'late' }), error: null });
    await vi.advanceTimersByTimeAsync(1000);
    expect(live.view()).toBeNull();
    hubs.last.connect(eventView());
    await flush();
    expect(live.state()).toBe('connected');
    await vi.advanceTimersByTimeAsync(joinTimeoutMs * 2);
    expect(live.state()).toBe('connected');
    expect(hubs.made.length).toBe(2);
  });

  it('looks for a removed event again now and then, and follows it once it is restored', async () => {
    const hub = await connected();
    hub.push('ended', 'event.notFound');
    expect(live.lookingAgain()).toBe(false);
    await vi.advanceTimersByTimeAsync(lookAgainMs - 1);
    expect(hubs.made.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(hubs.made.length).toBe(2);
    // The popup stays while it looks
    expect(live.state()).toBe('ended');
    expect(live.lookingAgain()).toBe(true);

    hubs.last.started.resolve();
    hubs.last.joined.resolve({ view: null, error: 'event.notFound' });
    await flush();
    expect(live.state()).toBe('ended');
    expect(live.lookingAgain()).toBe(false);

    // The server cannot be reached either: it looks again later
    await vi.advanceTimersByTimeAsync(lookAgainMs);
    hubs.last.started.reject(new Error('offline'));
    await flush();
    expect(live.state()).toBe('ended');
    expect(live.attempt()).toBe(0);
    await vi.advanceTimersByTimeAsync(lookAgainMs);
    expect(hubs.made.length).toBe(4);

    hubs.last.connect(eventView({ name: 'restored' }));
    await flush();
    expect(live.state()).toBe('connected');
    expect(live.endedCode()).toBeNull();
    expect(live.view()?.name).toBe('restored');
  });

  it('looks for a removed event at once when asked', async () => {
    const hub = await connected();
    hub.push('ended', 'event.notFound');
    live.retryNow();
    expect(hubs.made.length).toBe(2);
    expect(live.lookingAgain()).toBe(true);
    live.retryNow();
    expect(hubs.made.length).toBe(2);
  });

  it('does not look again after other ends', async () => {
    const hub = await connected();
    hub.push('ended', 'session.revoked');
    live.retryNow();
    await vi.advanceTimersByTimeAsync(lookAgainMs * 2);
    expect(hubs.made.length).toBe(1);
  });

  it('ends when a command of the same session was refused with 401', async () => {
    await connected();
    live.end('session.ended');
    expect(live.state()).toBe('ended');
    expect(live.endedCode()).toBe('session.ended');
  });

  it('ignores an end without a started connection', () => {
    live.end('session.ended');
    expect(live.state()).toBe('idle');
    expect(live.endedCode()).toBeNull();
  });

  it('stops, and ignores what the old connection still sends', async () => {
    const hub = await connected(eventView({ version: 2 }));
    live.stop();
    expect(live.state()).toBe('idle');
    expect(hub.stopped).toBe(true);
    hub.push('view', eventView({ version: 9 }));
    hub.push('ended', 'session.revoked');
    hub.close();
    expect(live.view()?.version).toBe(2);
    expect(live.state()).toBe('idle');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hubs.made.length).toBe(1);
  });

  it('stops waiting for a reconnect', async () => {
    const hub = await connected();
    hub.close();
    live.stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hubs.made.length).toBe(1);
    expect(live.retryIn()).toBeNull();
  });

  it('starts over for another event or token, forgetting the old view', async () => {
    await connected();
    live.start(eventId, 'team', 'new token');
    expect(live.view()).toBeNull();
    expect(live.state()).toBe('connecting');
    expect(hubs.made[0].stopped).toBe(true);
    expect(hubs.last.token).toBe('new token');
  });

  it('ignores a join which finishes after the connection was stopped', async () => {
    live.start(eventId, 'screen');
    const hub = hubs.last;
    live.stop();
    hub.connect(eventView());
    await flush();
    expect(live.view()).toBeNull();
    expect(live.state()).toBe('idle');
  });

  it('does not mind a connection which fails to stop', async () => {
    const hub = await connected();
    hub.stopFails = true;
    live.stop();
    await flush();
    expect(live.state()).toBe('idle');
  });

  it('stops and lets go of the browser events when the screen goes away', async () => {
    const hub = await connected();
    TestBed.resetTestingModule();
    expect(hub.stopped).toBe(true);
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hubs.made.length).toBe(1);
  });

  it('compares views by version, then by time', () => {
    const a = eventView({ version: 2, serverTime: '2026-12-06T17:00:00Z' });
    expect(isNewer(eventView({ version: 3, serverTime: '2026-12-06T16:00:00Z' }), a)).toBe(true);
    expect(isNewer(eventView({ version: 1, serverTime: '2026-12-06T18:00:00Z' }), a)).toBe(false);
    expect(isNewer(eventView({ version: 2, serverTime: '2026-12-06T17:00:01Z' }), a)).toBe(true);
    expect(isNewer(eventView({ version: 2, serverTime: '2026-12-06T17:00:00Z' }), a)).toBe(false);
  });
});
