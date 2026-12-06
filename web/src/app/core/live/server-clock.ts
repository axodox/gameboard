import { DestroyRef, inject, Signal, signal } from '@angular/core';
import { LiveConnection } from './live-connection';

/** How often the countdowns of the screens are updated, in ms. */
export const tickMs = 250;

/**
 * The server's time (ms since the epoch, see `LiveConnection.serverNow`), updated every `tickMs` while the
 * component which asks for it lives: what its countdowns count with. Call it in the component's injection context.
 */
export function serverClock(): Signal<number> {
  const live = inject(LiveConnection);
  const now = signal(live.serverNow());
  const timer = setInterval(() => now.set(live.serverNow()), tickMs);
  inject(DestroyRef).onDestroy(() => clearInterval(timer));
  return now.asReadonly();
}

/** The seconds from `now` (ms) until the time `at` (ISO text), negative once it passed. */
export function secondsUntil(at: string, now: number): number {
  return (Date.parse(at) - now) / 1000;
}
