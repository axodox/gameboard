import { computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiClient, CommandMethod } from '../api/api-client';
import { ApiError } from '../api/api-error';
import { PinStatus } from '../api/models';
import { SessionStore } from '../session/session-store';
import { LiveConnection } from './live-connection';

/** How long to wait for the pushed view of a command before going on anyway, in ms. */
export const shownTimeoutMs = 3000;

/** The phones which sign in to an event. */
export type PhoneRole = 'team' | 'referee';

interface Waiter {
  version: number;
  resolve: () => void;
}

/**
 * A phone of an event (the team and referee controllers provide one for their screens): its session, the live view
 * it follows (the public view until it signs in, then the view of its role) and its commands, with a way to wait
 * for the pushed view which shows a command.
 */
export abstract class PhoneContext {
  protected readonly api = inject(ApiClient);
  protected readonly sessions = inject(SessionStore);
  readonly live = inject(LiveConnection);

  private readonly eventId = signal('');
  /** Bumped when the stored session changes, so the token is read again. */
  protected readonly signIns = signal(0);
  private waiters: Waiter[] = [];

  /** The id of the event. */
  readonly event = this.eventId.asReadonly();
  /** The session token of the phone, null until it signs in. */
  readonly token = computed(() => {
    this.signIns();
    return this.sessions.token(this.role, this.eventId());
  });
  readonly view = this.live.view;

  protected constructor(private readonly role: PhoneRole) {
    effect(() => {
      const [event, token] = [this.eventId(), this.token()];
      if (event) untracked(() => this.live.start(event, token ? this.role : 'screen', token));
    });
    effect(() => {
      const version = this.view()?.version;
      if (version !== undefined) untracked(() => this.release(version));
    });
  }

  /** Follows the event `eventId`. */
  open(eventId: string): void {
    this.eventId.set(eventId);
  }

  /** Forgets the session (it ended, "Sign in again", "Sign out"): the phone follows the public view again. */
  signOut(): void {
    this.sessions.forget(this.role, this.eventId());
    this.signIns.update((n) => n + 1);
  }

  /**
   * Sends a command of the role (`path` under `/api/events/{event}/{role}`) and resolves with the revision whose
   * view shows it. A refusal because the session ended ends the live connection, whose popup says why.
   */
  async command(
    method: CommandMethod,
    path: string,
    body: unknown,
    requestId?: string,
  ): Promise<number | null> {
    try {
      return await this.api.command(method, this.url(`/${this.role}${path}`), body, {
        token: this.token(),
        requestId,
      });
    } catch (error) {
      if (error instanceof ApiError && error.isSessionEnded) {
        this.live.end(error.code ?? 'session.ended');
      }
      throw error;
    }
  }

  /**
   * Resolves once the live view shows the event at `version` or later (the answer of a command comes before its
   * pushed view), or after `shownTimeoutMs` if the view is late.
   */
  shown(version: number | null): Promise<void> {
    if (version === null || (this.view()?.version ?? -1) >= version) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = { version, resolve };
      this.waiters.push(waiter);
      setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        resolve();
      }, shownTimeoutMs);
    });
  }

  /**
   * The seconds left of a lockout of the PIN sign in whose status is at `path` (under the event's API) after too many
   * wrong PINs; null when it is not locked, or the server cannot say (the sign in says so when it is tried).
   */
  async pinLockout(path: string): Promise<number | null> {
    try {
      return (await this.api.get<PinStatus>(this.url(path))).retryAfterSeconds;
    } catch {
      return null;
    }
  }

  /** Keeps the token of a sign in: the phone follows the view of its role from now on. */
  protected saveSession(token: string): void {
    this.sessions.save(this.role, this.eventId(), token);
    this.signIns.update((n) => n + 1);
  }

  /** The address of `path` under the event's API. */
  protected url(path: string): string {
    return `/api/events/${this.eventId()}${path}`;
  }

  private release(version: number): void {
    const due = this.waiters.filter((waiter) => waiter.version <= version);
    this.waiters = this.waiters.filter((waiter) => waiter.version > version);
    due.forEach((waiter) => waiter.resolve());
  }
}
