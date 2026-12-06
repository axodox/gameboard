import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { matchView, settle, TeamBed, teamEventView } from '../../testing/team';
import { eventId, eventView } from '../../testing/views';
import { ScoreQueue } from './play/score-queue';
import { TeamContext } from './team-context';
import { TeamPage } from './team-page';
import { teamRoutes } from './team.routes';

describe('TeamPage', () => {
  let bed: TeamBed;
  let harness: RouterTestingHarness;
  const url = () => TestBed.inject(Router).url;
  const element = () => harness.routeNativeElement!;
  const go = async (path: string) => {
    await harness.navigateByUrl(`/team/${eventId}${path}`);
    await settle(harness.fixture);
  };
  /** The services of the page (it provides its own). */
  const page = <T>(token: new (...args: never[]) => T) =>
    harness.routeDebugElement!.injector.get(token as never) as T;

  beforeEach(async () => {
    bed = new TeamBed([{ path: 'team/:event', children: teamRoutes }]);
    harness = await RouterTestingHarness.create();
  });

  it('shows the team list to a phone which is not signed in', async () => {
    bed.hubs.autoJoin = [eventView()];
    await go('');
    expect(harness.routeDebugElement!.componentInstance).toBeInstanceOf(TeamPage);
    expect(page(TeamContext).event()).toBe(eventId);
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(element().querySelector('app-team-join')).not.toBeNull();
  });

  it('opens the sign in and team setup screens only without a session', async () => {
    bed.hubs.autoJoin = [eventView()];
    await go(`/sign-in/${eventView().teams[0].id}`);
    expect(element().querySelector('app-team-sign-in')).not.toBeNull();
    await go('/new');
    expect(element().querySelector('app-team-form')).not.toBeNull();
    await go('/new/member/add');
    expect(element().querySelector('app-member-editor')).not.toBeNull();
    await go('/edit');
    expect(url()).toBe(`/team/${eventId}`);
    await go('/edit/member/m1');
    expect(url()).toBe(`/team/${eventId}`);
    await go('/other');
    expect(url()).toBe(`/team/${eventId}`);
  });

  it('opens the team edit only with a session', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [teamEventView()];
    await go('/edit');
    expect(element().querySelector('app-team-form')).not.toBeNull();
    await go('/edit/member/m1');
    expect(element().querySelector('app-member-editor')).not.toBeNull();
    await go('/new');
    expect(url()).toBe(`/team/${eventId}`);
    await go('/sign-in/x');
    expect(url()).toBe(`/team/${eventId}`);
  });

  it('switches between the waiting and scoring screens as the event goes on', async () => {
    bed.signIn();
    await go('');
    expect(element().querySelector('.loading')!.textContent).toContain('Loading…');
    bed.hubs.last.connect(eventView());
    await settle(harness.fixture);
    // The public view is not the team's
    expect(element().querySelector('.loading')).not.toBeNull();

    await bed.push(teamEventView(), harness.fixture);
    expect(element().querySelector('app-team-waiting')).not.toBeNull();
    await bed.push(teamEventView({ phase: 'matchRunning', match: matchView([]) }), harness.fixture);
    expect(element().querySelector('app-team-scoring')).not.toBeNull();
    await bed.push(teamEventView({ phase: 'matchPaused', match: matchView([]) }), harness.fixture);
    expect(element().querySelector('app-team-scoring')).not.toBeNull();
    await bed.push(teamEventView({ phase: 'matchEnded', match: matchView([]) }), harness.fixture);
    expect(element().querySelector('app-team-waiting')).not.toBeNull();
  });

  it('signs in again after the session ended: the taps are dropped and the team list shows', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [teamEventView()];
    await go('/edit');
    const queue = page(ScoreQueue);
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e1' });
    bed.hubs.last.push('ended', 'session.revoked');
    await settle(harness.fixture);
    bed.hubs.autoJoin = [eventView()];
    const button = [...element().querySelectorAll<HTMLButtonElement>('button.action')].find(
      (b) => b.textContent!.trim() === 'Sign in again',
    )!;
    button.click();
    await settle(harness.fixture);
    expect(queue.commands()).toEqual([]);
    expect(bed.sessions.token('team', eventId)).toBeNull();
    expect(url()).toBe(`/team/${eventId}`);
    expect(element().querySelector('app-team-join')).not.toBeNull();
  });
});
