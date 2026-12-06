import { TestBed } from '@angular/core/testing';
import { Clock } from './clock';

describe('Clock', () => {
  afterEach(() => vi.useRealTimers());

  it('tells the time of the device', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T17:30:00Z'));
    expect(TestBed.inject(Clock).now()).toBe(Date.parse('2026-12-06T17:30:00Z'));
  });
});
