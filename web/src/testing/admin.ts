import { Provider } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes, withComponentInputBinding } from '@angular/router';
import { ApiClient, RequestOptions } from '../app/core/api/api-client';
import { ApiError, Problem } from '../app/core/api/api-error';
import { GameDocument, RuleDocument, TemplateDocument } from '../app/core/api/library';
import { EventSummary, EventView } from '../app/core/api/models';
import { HUB_FACTORY } from '../app/core/live/hub';
import { SessionStore } from '../app/core/session/session-store';
import { Clock } from '../app/core/time/clock';
import { AdminSession } from '../app/admin/admin-session';
import { FakeHubs } from './fake-hub';
import { settle } from './team';

/** A rule of the sample game: "Coins" (+10 each, per member). */
export function ruleDocument(overrides: Partial<RuleDocument> = {}): RuleDocument {
  return {
    id: 'r-coins',
    isActive: true,
    name: 'Coins',
    description: 'Each coin collected',
    icon: '',
    type: 'positive',
    points: 10,
    isPerMember: true,
    firstTeamBonus: null,
    limit: null,
    streak: null,
    ...overrides,
  };
}

/** The sample game of the library: "Platformer race", hot seat with spies, 25 minutes, with a summit and coins. */
export function gameDocument(overrides: Partial<GameDocument> = {}): GameDocument {
  return {
    id: 'g-platformer',
    isActive: true,
    name: 'Platformer race',
    description: 'Race up the level, collect coins and avoid falls.',
    icon: 'mountain',
    matchLength: '00:25:00',
    hotSeatInterval: '00:01:00',
    spySwapInterval: '00:03:00',
    rules: [
      ruleDocument({
        id: 'r-summit',
        name: 'Reach the summit',
        description: 'Get to the top of the level',
        type: 'objective',
        points: 200,
        isPerMember: false,
        firstTeamBonus: 100,
      }),
      ruleDocument(),
    ],
    ...overrides,
  };
}

/** The sample template: the platformer, a 10 minute break, and the platformer again (with its own ids). */
export function templateDocument(overrides: Partial<TemplateDocument> = {}): TemplateDocument {
  return {
    id: 't-friday',
    isActive: true,
    name: 'Friday team building',
    description: 'Two rounds, snacks in the break.',
    plannedStartTime: '17:30:00',
    maxTeams: 2,
    agenda: [
      { id: 'ti1', game: gameDocument(), breakDuration: null },
      { id: 'ti2', game: null, breakDuration: '00:10:00' },
      { id: 'ti3', game: gameDocument({ name: 'Platformer rematch' }), breakDuration: null },
    ],
    ...overrides,
  };
}

/** The card of the sample event on the games and events page: running its second of three matches. */
export function eventSummary(overrides: Partial<EventSummary> = {}): EventSummary {
  return {
    id: 'e-friday',
    templateId: 't-friday',
    name: 'Friday team building',
    description: '',
    isActive: true,
    createdAt: '2026-12-05T10:00:00Z',
    plannedStart: '2026-12-05T16:30:00Z',
    phase: 'matchRunning',
    finishedAt: null,
    winnerRevealedAt: null,
    archivedAt: null,
    teams: [
      { id: 'team-orange', name: 'Team Orange', color: '#FF8A3D', total: 755 },
      { id: 'team-blue', name: 'Team Blue', color: '#3DA5FF', total: 720 },
    ],
    matchCount: 3,
    matchesPlayed: 1,
    startedAt: '2026-12-05T16:30:00Z',
    currentMatch: 2,
    agendaMatches: 3,
    photoCount: 7,
    ...overrides,
  };
}

/** A refusal of the server with `code` (`status` 400 unless given). */
export function refusal(code: string, status = 400, problem: Problem = {}): ApiError {
  return new ApiError(status, { status, code, ...problem });
}

/** No answer from the server, after the retries. */
export function offline(): ApiError {
  return new ApiError(0, null);
}

/** A request the fake API received. */
export interface ApiCall {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
  readonly options: RequestOptions | undefined;
}

/** What the fake API answers: a value, an error to throw, or a function of the body giving either (maybe later). */
export type Answer = unknown;

/**
 * The API in memory: each request (`"METHOD url"`) is answered from `answers` (a value, an `Error` to throw, or a
 * function of the request body), and kept in `calls`. A request without an answer fails the test.
 */
export class FakeApi {
  readonly calls: ApiCall[] = [];
  readonly answers = new Map<string, Answer>();
  /** The tags (`ETag`) of the answers of `tagged` requests, by `"METHOD url"`. */
  readonly etags = new Map<string, string>();

  readonly get = (url: string, options?: RequestOptions) =>
    this.call('GET', url, undefined, options);
  readonly post = (url: string, body?: unknown, options?: RequestOptions) =>
    this.call('POST', url, body, options);
  readonly put = (url: string, body?: unknown, options?: RequestOptions) =>
    this.call('PUT', url, body, options);
  readonly delete = (url: string, options?: RequestOptions) =>
    this.call('DELETE', url, undefined, options);
  readonly command = (method: string, url: string, body?: unknown, options?: RequestOptions) =>
    this.call(method, url, body, options);
  readonly tagged = async (
    method: string,
    url: string,
    body?: unknown,
    options?: RequestOptions,
  ) => ({
    body: await this.call(method, url, body, options),
    etag: this.etags.get(`${method} ${url}`) ?? null,
  });

  /** Answers `"METHOD url"` with `answer` from now on. */
  on(request: string, answer: Answer): this {
    this.answers.set(request, answer);
    return this;
  }

  /** Answers `"METHOD url"` with the tag `etag` (`ETag`) from now on. */
  tag(request: string, etag: string): this {
    this.etags.set(request, etag);
    return this;
  }

  /** The requests to `"METHOD url"`. */
  sent(request: string): ApiCall[] {
    return this.calls.filter((call) => `${call.method} ${call.url}` === request);
  }

  private async call(method: string, url: string, body: unknown, options?: RequestOptions) {
    this.calls.push({ method, url, body, options });
    const key = `${method} ${url}`;
    if (!this.answers.has(key)) throw new Error(`Unexpected request ${key}`);
    const answer = this.answers.get(key);
    const value =
      typeof answer === 'function' ? await (answer as (b: unknown) => unknown)(body) : answer;
    if (value instanceof Error) throw value;
    return value;
  }
}

/** A promise the test settles by hand. */
export function later<T = unknown>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The test bed of the admin pages: the fake API, a fake live connection and a fake clock. */
export class AdminBed {
  readonly api = new FakeApi();
  readonly hubs = new FakeHubs();
  /** The device's time, in ms. */
  now = Date.parse('2026-12-06T17:00:00Z');
  private version = 100;

  constructor(routes: Routes = [], providers: Provider[] = []) {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        { provide: ApiClient, useValue: this.api },
        { provide: HUB_FACTORY, useValue: this.hubs.factory },
        { provide: Clock, useValue: { now: () => this.now } },
        ...providers,
      ],
    });
  }

  get session(): AdminSession {
    return TestBed.inject(AdminSession);
  }

  get router(): Router {
    return TestBed.inject(Router);
  }

  /** Stores an admin session in the browser (before the page opens). */
  unlock(token = 'admin-token'): void {
    TestBed.inject(SessionStore).save('admin', undefined, token);
  }

  /** The server pushes `view` (as a newer version unless it has one above the last). */
  async push(view: EventView, fixture?: ComponentFixture<unknown>): Promise<EventView> {
    const pushed = { ...view, version: Math.max(view.version, ++this.version) };
    this.version = pushed.version;
    this.hubs.last.push('view', pushed);
    await settle(fixture);
    return pushed;
  }
}
