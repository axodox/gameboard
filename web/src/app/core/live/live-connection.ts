import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { EventView, JoinResult, ViewRole } from '../api/models';
import { Clock } from '../time/clock';
import { Hub, HUB_FACTORY, serverTimeoutMs } from './hub';

/**
 * - `idle`: not started (or stopped).
 * - `connecting`: the first connection of the page.
 * - `connected`: following the event.
 * - `reconnecting`: the connection was lost (or never came up): waiting for the next attempt, or trying.
 * - `ended`: the server stopped this connection for good (`endedCode`): signed in on another phone, the session
 *   ended, the event was removed. Only starting again (after signing in again) helps; a removed event is looked
 *   for again now and then, as the organizer may restore it.
 */
export type LiveState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended';

/** The wait before reconnect attempt `attempt` (from 1): 1, 2, 4, 8 s, then every 10 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), 10_000);
}

/** How long connecting and joining may take before the attempt counts as lost (a server which does not answer). */
export const joinTimeoutMs = serverTimeoutMs;

/** How often a page whose event was not found looks for it again. */
export const lookAgainMs = 10_000;

/**
 * Whether `view` is newer than `than`: a higher version, or of equal versions (a phase which changed with time
 * alone) the one computed later.
 */
export function isNewer(view: EventView, than: EventView): boolean {
  return (
    view.version > than.version ||
    (view.version === than.version && Date.parse(view.serverTime) > Date.parse(than.serverTime))
  );
}

interface Target {
  eventId: string;
  role: ViewRole;
  token: string | null;
}

/**
 * The live view of an event (SignalR, see `EventHub` on the server). Provide it in the component of a screen and
 * `start` it: `view` then always holds the newest view of the event for the role.
 *
 * A lost connection is retried with growing waits (`reconnectDelay`) and resynced with a new snapshot (the server
 * restarts its versions, so the first view of a connection replaces the old one). The browser's online and
 * visibility events shorten the wait: a phone unlocked tries at once, and one back on the Wi-Fi starts over at once
 * with short waits (see `backOnline`). While it is down,
 * `state` is `reconnecting` with the `attempt` and the seconds until the next one (`retryIn`), for the
 * "Reconnecting…" popup.
 */
@Injectable()
export class LiveConnection {
  private readonly createHub = inject(HUB_FACTORY);
  private readonly clock = inject(Clock);

  private readonly latest = signal<EventView | null>(null);
  private readonly currentState = signal<LiveState>('idle');
  private readonly attemptNumber = signal(0);
  private readonly retryAt = signal<number | null>(null);
  private readonly now = signal(0);
  private readonly ended = signal<string | null>(null);
  private readonly looking = signal(false);

  /** The newest view, null until the first one arrives (it stays while reconnecting). */
  readonly view = this.latest.asReadonly();
  readonly state = this.currentState.asReadonly();
  /** The reconnect attempt, from 1 (0 while connected). */
  readonly attempt = this.attemptNumber.asReadonly();
  /** Seconds until the next reconnect attempt, null while one is running. */
  readonly retryIn = computed(() => {
    const at = this.retryAt();
    return at === null ? null : Math.max(0, Math.ceil((at - this.now()) / 1000));
  });
  /** Why the server ended the connection (`session.revoked`, `session.ended`, `event.notFound`, …). */
  readonly endedCode = this.ended.asReadonly();
  /** Looking for a removed event again (`retryNow`), while the state stays `ended`. */
  readonly lookingAgain = this.looking.asReadonly();

  private target: Target | null = null;
  /** The failed attempts the next wait is based on: since the connection was lost, or the phone came back online. */
  private backoff = 0;
  private hub: Hub | null = null;
  /** The next view replaces the current one whatever its version (a new connection, see the class comment). */
  private fresh = true;
  private offset = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private joinTimer?: ReturnType<typeof setTimeout>;
  private countdown?: ReturnType<typeof setInterval>;

  constructor() {
    const document = inject(DOCUMENT);
    const window = document.defaultView!;
    const online = () => this.backOnline();
    // The socket of a phone which left the Wi-Fi may look open for a while: start over at once
    const offline = () => {
      if (this.hub && this.currentState() === 'connected') this.lost(this.hub);
    };
    const visible = () => {
      if (document.visibilityState === 'visible') this.retryNow();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    });
  }

  /** Follows `eventId` in the view of `role` (instead of what it followed before), with the session `token`. */
  start(eventId: string, role: ViewRole, token: string | null = null): void {
    this.stop();
    this.target = { eventId, role, token };
    this.latest.set(null);
    void this.connect();
  }

  /** Stops following the event. */
  stop(): void {
    this.target = null;
    this.ended.set(null);
    this.attemptNumber.set(0);
    this.backoff = 0;
    this.currentState.set('idle');
    this.closeHub();
  }

  /** Tries to reconnect (or to find a removed event) now instead of at the end of the wait. */
  retryNow(): void {
    if (this.hub === null && (this.currentState() === 'reconnecting' || this.eventGone())) {
      void this.connect();
    }
  }

  /**
   * The browser says it is back online. While connecting (the page's first connection) or reconnecting, an attempt
   * made while it was offline cannot succeed (or hangs until its timeout), so it is given up for a new one, and the
   * waits start short again: the first attempts may still fail while the Wi-Fi finishes connecting, and a phone which
   * was offline for a while would otherwise wait 10 s for the next one.
   */
  private backOnline(): void {
    const state = this.currentState();
    if (state !== 'connecting' && state !== 'reconnecting') {
      this.retryNow();
      return;
    }
    this.backoff = 0;
    this.closeHub();
    void this.connect();
  }

  /**
   * Ends the connection for good with a session code: from the server, or from a request which was refused with
   * `401` (the phone has the same session for its commands).
   */
  end(code: string): void {
    if (!this.target) return;
    this.ended.set(code);
    this.currentState.set('ended');
    this.closeHub();
    if (this.eventGone()) this.lookAgainLater();
  }

  /** The server's time now, in ms (the device's clock may be off): what the countdowns count with. */
  serverNow(): number {
    return this.clock.now() + this.offset;
  }

  private async connect(): Promise<void> {
    const target = this.target!;
    this.clearTimers();
    // Looking for a removed event keeps its popup until the event is back
    if (this.eventGone()) this.looking.set(true);
    else this.currentState.set(this.attemptNumber() === 0 ? 'connecting' : 'reconnecting');
    const hub = this.createHub(target.token);
    this.hub = hub;
    this.fresh = true;
    hub.on('view', (view: EventView) => {
      if (hub === this.hub) this.accept(view);
    });
    hub.on('ended', (code: string) => {
      if (hub === this.hub) this.end(code);
    });
    hub.onclose(() => this.lost(hub));

    // A server which accepts the connection but does not answer would leave the attempt running for good
    this.joinTimer = setTimeout(() => this.lost(hub), joinTimeoutMs);
    let result: JoinResult;
    try {
      await hub.start();
      result = await hub.invoke<JoinResult>('Join', target.eventId, target.role);
    } catch {
      this.lost(hub);
      return;
    }
    // Stopped, ended or lost while joining
    if (hub !== this.hub) return;
    clearTimeout(this.joinTimer);
    if (result.error) {
      this.end(result.error);
      return;
    }
    this.accept(result.view!);
    this.ended.set(null);
    this.looking.set(false);
    this.attemptNumber.set(0);
    this.backoff = 0;
    this.currentState.set('connected');
  }

  /** The connection `hub` was lost (or could not be made): wait, then try again. */
  private lost(hub: Hub): void {
    if (hub !== this.hub) return;
    this.closeHub();
    if (this.eventGone()) {
      // The server cannot be reached either: the popup of the removed event stays, the next look is later
      this.lookAgainLater();
      return;
    }
    this.attemptNumber.update((attempt) => attempt + 1);
    this.currentState.set('reconnecting');

    const delay = reconnectDelay(++this.backoff);
    this.retryAt.set(this.clock.now() + delay);
    this.now.set(this.clock.now());
    this.countdown = setInterval(() => this.now.set(this.clock.now()), 250);
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  private eventGone(): boolean {
    return this.currentState() === 'ended' && this.ended() === 'event.notFound';
  }

  private lookAgainLater(): void {
    this.retryTimer = setTimeout(() => void this.connect(), lookAgainMs);
  }

  private accept(view: EventView): void {
    const current = this.latest();
    if (!this.fresh && current && !isNewer(view, current)) return;
    this.fresh = false;
    this.latest.set(view);
    this.offset = Date.parse(view.serverTime) - this.clock.now();
  }

  private closeHub(): void {
    this.clearTimers();
    this.looking.set(false);
    const hub = this.hub;
    this.hub = null;
    // Stopping a connection which is already down is harmless; its close event is ignored (it is not `this.hub`)
    hub?.stop().catch(() => undefined);
  }

  private clearTimers(): void {
    clearTimeout(this.retryTimer);
    clearTimeout(this.joinTimer);
    clearInterval(this.countdown);
    this.retryAt.set(null);
  }
}
