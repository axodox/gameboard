import { Injectable } from '@angular/core';

/**
 * The time of the device. Code asks the clock instead of the global `Date`, so tests can set the time
 * (the countdowns follow the server's time, see `LiveConnection.serverNow`).
 */
@Injectable({ providedIn: 'root' })
export class Clock {
  /** Milliseconds since the epoch. */
  now(): number {
    return Date.now();
  }
}
