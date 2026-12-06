import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Provider } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Routes, withComponentInputBinding } from '@angular/router';
import {
  EventView,
  MatchView,
  MemberMatchView,
  RuleScoreView,
  RuleView,
  TeamView,
} from '../app/core/api/models';
import { HUB_FACTORY } from '../app/core/live/hub';
import { LiveConnection } from '../app/core/live/live-connection';
import { SessionStore } from '../app/core/session/session-store';
import { Clock } from '../app/core/time/clock';
import { TeamDraft } from '../app/team/form/team-draft';
import { ScoreQueue } from '../app/team/play/score-queue';
import { TeamContext } from '../app/team/team-context';
import { FakeHubs } from './fake-hub';
import { eventId, eventView, team } from './views';

/** The phone's team in the team views: Team Orange, approved. */
export const orangeId = team().id;
export const blueId = 'a1b2c3d4-0000-4000-8000-000000000002';

/** The other team of the sample event. */
export function blueTeam(overrides: Partial<TeamView> = {}): TeamView {
  return team({
    id: blueId,
    name: 'Team Blue',
    color: '#3DA5FF',
    isApproved: true,
    members: [{ id: 'b1', name: 'Csaba', isActive: true, photo: null, photoConsent: false }],
    ...overrides,
  });
}

export function rule(overrides: Partial<RuleView> = {}): RuleView {
  return {
    id: 'r1',
    name: 'Coins collected',
    description: '',
    icon: '🪙',
    type: 'positive',
    points: 10,
    isPerMember: false,
    limit: null,
    firstTeamBonus: null,
    streak: null,
    ...overrides,
  };
}

/** The line of a rule in a team's match report. */
export function ruleScore(ruleId: string, overrides: Partial<RuleScoreView> = {}): RuleScoreView {
  return {
    ruleId,
    reported: 0,
    adjustment: 0,
    counted: 0,
    points: 0,
    claim: null,
    claimMatchSeconds: null,
    isFirst: false,
    bonus: 0,
    ...overrides,
  };
}

export function role(memberId: string, overrides: Partial<MemberMatchView> = {}): MemberMatchView {
  return { memberId, score: 0, role: 'none', next: 'none', ...overrides };
}

/** Match 1 of the sample event running with `rules`: Anna plays (hot seat), Bence is off. */
export function matchView(rules: RuleView[], overrides: Partial<MatchView> = {}): MatchView {
  const game = { ...eventView().agenda[0].game!, rules };
  return {
    itemId: 'i1',
    number: 1,
    game,
    status: 'running',
    startedAt: '2026-12-06T16:50:00Z',
    endedAt: null,
    endReason: null,
    completedAt: null,
    lengthSeconds: 1200,
    elapsedSeconds: 600,
    timeLeftSeconds: 600,
    endsAt: '2026-12-06T17:10:00Z',
    isOvertime: false,
    isTiePending: false,
    pause: null,
    queuedPause: null,
    round: null,
    teams: [
      {
        teamId: orangeId,
        total: 0,
        before: 0,
        rules: rules.map((r) => ruleScore(r.id)),
        members: [role('m1', { role: 'playing' }), role('m2', { role: 'off' })],
        spySwapAt: null,
      },
      { teamId: blueId, total: 0, before: 0, rules: null, members: [], spySwapAt: null },
    ],
    log: null,
    ...overrides,
  };
}

/** The view of Team Orange's phone: both teams registered and approved, registration closed. */
export function teamEventView(overrides: Partial<EventView> = {}): EventView {
  return eventView({
    role: 'team',
    teamId: orangeId,
    registrationOpen: false,
    teams: [team({ isApproved: true }), blueTeam()],
    ...overrides,
  });
}

/** Lets effects, the fake connection and the pages react (real timers). */
export async function settle(fixture?: ComponentFixture<unknown>): Promise<void> {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await fixture?.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
  }
  TestBed.tick();
}

/**
 * The test bed of the team controller's screens: the services `TeamPage` provides (at the root here), a fake live
 * connection, a fake clock at the sample view's server time and the HTTP testing backend.
 */
export class TeamBed {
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
        TeamContext,
        ScoreQueue,
        TeamDraft,
        ...providers,
      ],
    });
  }

  get http(): HttpTestingController {
    return TestBed.inject(HttpTestingController);
  }

  get context(): TeamContext {
    return TestBed.inject(TeamContext);
  }

  get sessions(): SessionStore {
    return TestBed.inject(SessionStore);
  }

  /** Stores the team session of the phone (before `open`). */
  signIn(token = 'team-token'): void {
    this.sessions.save('team', eventId, token);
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
}

/** The text of the first element matching `selector`, trimmed and with single spaces. */
export function textOf(root: HTMLElement, selector: string): string | undefined {
  return root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
}

/** The texts of all elements matching `selector`. */
export function textsOf(root: HTMLElement, selector: string): string[] {
  return [...root.querySelectorAll(selector)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
}

/** Clicks the button whose text is `text`. */
export function clickButton(root: HTMLElement, text: string): void {
  const button = [...root.querySelectorAll<HTMLElement>('button, a')].find(
    (b) => b.textContent!.replace(/\s+/g, ' ').trim() === text,
  );
  if (!button) throw new Error(`No button "${text}"`);
  button.click();
}
