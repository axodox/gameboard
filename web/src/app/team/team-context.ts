import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ApiClient, CommandMethod } from '../core/api/api-client';
import { ApiError } from '../core/api/api-error';
import { TeamView, TokenResponse } from '../core/api/models';
import { LiveConnection } from '../core/live/live-connection';
import { SessionStore } from '../core/session/session-store';

/** How long to wait for the pushed view of a command before going on anyway, in ms. */
export const shownTimeoutMs = 3000;

/** A member as the team setup and edit screens send it (`MemberDraft` on the server). */
export interface MemberRequest {
  id: string;
  name: string;
  isActive: boolean;
  photoConsent: boolean;
  /** A new photo, as a JPEG data URL. */
  photo: string | null;
  removePhoto: boolean;
}

/** "Slide to create the team". */
export interface CreateTeamRequest {
  name: string;
  color: string;
  pin: string;
  members: MemberRequest[];
}

interface CreateTeamResponse {
  teamId: string;
  token: string;
}

interface Waiter {
  version: number;
  resolve: () => void;
}

/**
 * The team phone of an event (provided by `TeamPage` for its screens): its session, the live view it follows (the
 * public view until it signs in, then its team's view) and the team's requests.
 */
@Injectable()
export class TeamContext {
  private readonly api = inject(ApiClient);
  private readonly sessions = inject(SessionStore);
  readonly live = inject(LiveConnection);

  private readonly eventId = signal('');
  /** Bumped when the stored session changes, so the token is read again. */
  private readonly signIns = signal(0);
  private waiters: Waiter[] = [];

  /** The id of the event. */
  readonly event = this.eventId.asReadonly();
  /** The session token of the phone, null until it signs in. */
  readonly token = computed(() => {
    this.signIns();
    return this.sessions.token('team', this.eventId());
  });
  readonly view = this.live.view;
  /** The phone's own team, once it follows its team's view. */
  readonly team = computed<TeamView | null>(() => {
    const view = this.view();
    return view?.role === 'team' ? view.teams.find((team) => team.id === view.teamId)! : null;
  });
  /** The other teams of the event. */
  readonly others = computed(() => {
    const view = this.view();
    return view?.teams.filter((team) => team.id !== view.teamId) ?? [];
  });
  /** The team signed in on this phone: from its view, or as it was last seen (the session may end before a view). */
  readonly teamName = computed(() => {
    this.signIns();
    return this.team()?.name ?? this.sessions.teamName(this.eventId()) ?? '';
  });
  /** The id of the team signed in on this phone, as `teamName`; null when the phone never saw it. */
  readonly teamId = computed(() => {
    this.signIns();
    return this.team()?.id ?? this.sessions.teamId(this.eventId());
  });

  constructor() {
    effect(() => {
      const [event, token] = [this.eventId(), this.token()];
      if (event) untracked(() => this.live.start(event, token ? 'team' : 'screen', token));
    });
    effect(() => {
      const team = this.team();
      if (team) this.sessions.saveTeam(this.eventId(), team);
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

  /** Signs the phone in to a team with its PIN; signs out the team's other phone. */
  async signIn(team: TeamView, pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>(this.url(`/teams/${team.id}/sign-in`), {
      pin,
      deviceId: this.sessions.deviceId(),
    });
    this.signedIn(token, team);
  }

  /** Sets the new PIN of a team whose PIN the organizer reset, which signs the phone in. */
  async setPin(team: TeamView, pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>(this.url(`/teams/${team.id}/pin`), {
      pin,
      deviceId: this.sessions.deviceId(),
    });
    this.signedIn(token, team);
  }

  /** Creates the team, which signs the phone in to it. `requestId` makes sending it again harmless. */
  async createTeam(request: CreateTeamRequest, requestId: string): Promise<void> {
    const { teamId, token } = await this.api.post<CreateTeamResponse>(
      this.url('/teams'),
      { ...request, deviceId: this.sessions.deviceId() },
      { requestId },
    );
    this.signedIn(token, { id: teamId, name: request.name.trim() });
  }

  /** Forgets the session (it ended, or "Sign in again"): the phone shows the team list again. */
  signOut(): void {
    this.sessions.forget('team', this.eventId());
    this.signIns.update((n) => n + 1);
  }

  /**
   * Sends a command of the team (`path` under `/api/events/{event}/team`) and resolves with the revision whose view
   * shows it. A refusal because the session ended ends the live connection, whose popup says why.
   */
  async command(
    method: CommandMethod,
    path: string,
    body: unknown,
    requestId?: string,
  ): Promise<number | null> {
    try {
      return await this.api.command(method, this.url(`/team${path}`), body, {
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

  private release(version: number): void {
    const due = this.waiters.filter((waiter) => waiter.version <= version);
    this.waiters = this.waiters.filter((waiter) => waiter.version > version);
    due.forEach((waiter) => waiter.resolve());
  }

  private signedIn(token: string, team: { readonly id: string; readonly name: string }): void {
    this.sessions.save('team', this.eventId(), token);
    this.sessions.saveTeam(this.eventId(), team);
    this.signIns.update((n) => n + 1);
  }

  private url(path: string): string {
    return `/api/events/${this.eventId()}${path}`;
  }
}
