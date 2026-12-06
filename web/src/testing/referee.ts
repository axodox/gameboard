import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { Provider } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes, withComponentInputBinding } from '@angular/router';
import {
  AgendaItemView,
  ClaimView,
  EventView,
  ItemStatus,
  MatchResultView,
  MatchView,
  RefereeView,
  RuleView,
} from '../app/core/api/models';
import { HUB_FACTORY } from '../app/core/live/hub';
import { LiveConnection } from '../app/core/live/live-connection';
import { tickMs } from '../app/core/live/server-clock';
import { SessionStore } from '../app/core/session/session-store';
import { Clock } from '../app/core/time/clock';
import { MatchActions } from '../app/referee/match-actions';
import { RefereeContext } from '../app/referee/referee-context';
import { Confirmation, ConfirmRequest } from '../app/shared/confirm-sheet/confirmation';
import { FakeHubs } from './fake-hub';
import { blueId, blueTeam, matchView, orangeId, ruleScore, settle } from './team';
import { eventId, eventView, team } from './views';

/** The referee part of a referee view: nothing to decide. */
export function refereePart(overrides: Partial<RefereeView> = {}): RefereeView {
  return {
    claims: [],
    lastDecision: null,
    isFinishPromptShown: false,
    startBlockedBy: null,
    ...overrides,
  };
}

/** The view of the referee's phone: both teams registered and approved, before the event. */
export function refereeView(overrides: Partial<EventView> = {}): EventView {
  return eventView({
    role: 'referee',
    isRefereePinSet: true,
    registrationOpen: false,
    teams: [team({ isApproved: true }), blueTeam()],
    referee: refereePart(),
    ...overrides,
  });
}

const [sampleMatch, sampleBreak] = eventView().agenda;

/** A match of the agenda (the sample event's "Quick race", 20 minutes). */
export function agendaMatch(
  id: string,
  number: number,
  status: ItemStatus,
  overrides: Partial<AgendaItemView> = {},
): AgendaItemView {
  return { ...sampleMatch, id, number, status, ...overrides };
}

/** A break of the agenda (10 minutes). */
export function agendaBreak(
  id: string,
  status: ItemStatus,
  overrides: Partial<AgendaItemView> = {},
): AgendaItemView {
  return { ...sampleBreak, id, status, ...overrides };
}

/** The result of a played match: Team Orange's and Team Blue's scores. */
export function matchResult(
  orange: number,
  blue: number,
  overrides: Partial<MatchResultView> = {},
): MatchResultView {
  const winners = orange === blue ? [orangeId, blueId] : [orange > blue ? orangeId : blueId];
  return {
    scores: { [orangeId]: orange, [blueId]: blue },
    winners,
    isDraw: orange === blue,
    isAbandoned: false,
    ...overrides,
  };
}

/** Match 1 running with `rules`, as the referee sees it: the reports of both teams. */
export function refereeMatch(rules: RuleView[], overrides: Partial<MatchView> = {}): MatchView {
  const match = matchView(rules);
  return {
    ...match,
    teams: match.teams.map((line) => ({ ...line, rules: rules.map((r) => ruleScore(r.id)) })),
    log: [],
    ...overrides,
  };
}

/** A pending claim of `teamId` on the rule `ruleId`. */
export function claim(
  entryId: string,
  teamId: string,
  ruleId: string,
  overrides: Partial<ClaimView> = {},
): ClaimView {
  return {
    entryId,
    teamId,
    ruleId,
    time: '2026-12-06T16:55:00Z',
    matchSeconds: 300,
    status: 'pending',
    decidedAt: null,
    ...overrides,
  };
}

export { blueId, orangeId };

/**
 * The test bed of the referee controller's screens: the services `RefereePage` provides (at the root here), a fake
 * live connection, a fake clock at the sample view's server time and the HTTP testing backend.
 */
export class RefereeBed {
  readonly hubs = new FakeHubs();
  /** The device's time, in ms. */
  now = Date.parse('2026-12-06T17:00:00Z');
  private version = 100;

  constructor(routes: Routes = [], providers: Provider[] = []) {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: HUB_FACTORY, useValue: this.hubs.factory },
        { provide: Clock, useValue: { now: () => this.now } },
        LiveConnection,
        RefereeContext,
        MatchActions,
        ...providers,
      ],
    });
  }

  get http(): HttpTestingController {
    return TestBed.inject(HttpTestingController);
  }

  get context(): RefereeContext {
    return TestBed.inject(RefereeContext);
  }

  get sessions(): SessionStore {
    return TestBed.inject(SessionStore);
  }

  get confirmation(): Confirmation {
    return TestBed.inject(Confirmation);
  }

  get router(): Router {
    return TestBed.inject(Router);
  }

  /** The request on the confirmation sheet (which is open). */
  get sheet(): ConfirmRequest {
    return this.confirmation.request()!;
  }

  /** Stores the referee session of the phone (before `open`). */
  signIn(token = 'referee-token'): void {
    this.sessions.save('referee', eventId, token);
  }

  /** Follows the sample event, whose connection joins with `view`. */
  async open(view: EventView, fixture?: ComponentFixture<unknown>): Promise<void> {
    this.hubs.autoJoin = [view];
    this.context.open(eventId);
    await settle(fixture);
  }

  /** The server pushes `view` (as a newer version unless it has one above the last). */
  async push(view: EventView, fixture?: ComponentFixture<unknown>): Promise<EventView> {
    const pushed = { ...view, version: Math.max(view.version, ++this.version) };
    this.version = pushed.version;
    this.hubs.last.push('view', pushed);
    await settle(fixture);
    return pushed;
  }

  /** The referee command to `path` which was sent (one), checked to have `method`. */
  expect(method: string, path: string): TestRequest {
    const request = this.http.expectOne(`/api/events/${eventId}/referee${path}`);
    expect(request.request.method).toBe(method);
    return request;
  }

  /**
   * Answers the referee command to `path` as run, and pushes `view` as the revision which shows it (the command
   * waits for it).
   */
  async run(
    method: string,
    path: string,
    view: EventView,
    fixture?: ComponentFixture<unknown>,
  ): Promise<TestRequest> {
    const request = this.expect(method, path);
    const version = this.version + 1;
    request.flush(null, {
      status: 204,
      statusText: 'No Content',
      headers: { 'X-Event-Version': `${version}` },
    });
    await settle(fixture);
    await this.push({ ...view, version }, fixture);
    return request;
  }

  /** Moves the device's time on by `ms`, and waits for the screens' clocks to tick. */
  async later(ms: number, fixture?: ComponentFixture<unknown>): Promise<void> {
    this.now += ms;
    await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
    await settle(fixture);
  }

  /** Refuses the referee command to `path` with the problem `code`. */
  async refuse(
    method: string,
    path: string,
    code: string,
    fixture?: ComponentFixture<unknown>,
  ): Promise<void> {
    this.expect(method, path).flush(
      { status: 400, code },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle(fixture);
  }
}
