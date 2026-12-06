import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeHubs } from '../../../testing/fake-hub';
import { HUB_FACTORY } from './hub';
import { LiveConnection } from './live-connection';
import { secondsUntil, serverClock, tickMs } from './server-clock';

@Component({ template: '', providers: [LiveConnection] })
class Countdown {
  readonly live = inject(LiveConnection);
  readonly now = serverClock();
}

describe('serverClock', () => {
  afterEach(() => vi.useRealTimers());

  it('follows the server time while the component lives', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    TestBed.configureTestingModule({
      providers: [{ provide: HUB_FACTORY, useValue: new FakeHubs().factory }],
    });
    const fixture = TestBed.createComponent(Countdown);
    const countdown = fixture.componentInstance;
    expect(countdown.now()).toBe(1_000_000);
    vi.advanceTimersByTime(tickMs);
    expect(countdown.now()).toBe(1_000_000 + tickMs);
    fixture.destroy();
    vi.advanceTimersByTime(tickMs);
    expect(countdown.now()).toBe(1_000_000 + tickMs);
  });

  it('counts the seconds until a time', () => {
    expect(secondsUntil('2026-12-06T17:00:10Z', Date.parse('2026-12-06T17:00:00Z'))).toBe(10);
    expect(secondsUntil('2026-12-06T17:00:00Z', Date.parse('2026-12-06T17:00:02.5Z'))).toBe(-2.5);
  });
});
