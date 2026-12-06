import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { clickButton, matchView, orangeId, settle, TeamBed, teamEventView, textOf, textsOf } from '../../testing/team';
import { eventId, eventView } from '../../testing/views';
import { ApiError } from '../core/api/api-error';
import { TeamDraft } from './form/team-draft';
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

  it('signs in again after the session ended: says how many taps were not sent, then opens the PIN entry', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [teamEventView()];
    await go('/edit');
    const queue = page(ScoreQueue);
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e1' });
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e2' });
    // An unsaved draft: another phone may change the team before this one signs in again (with the same token)
    const draft = page(TeamDraft);
    draft.toggle('m2');
    expect(draft.changes()).toEqual(['Bence back in']);
    bed.hubs.last.push('ended', 'session.revoked');
    await settle(harness.fixture);
    expect(textOf(element(), '[role=alertdialog] .unsent')).toBe(
      '2 entries were not sent from this phone. Enter them again on the phone that controls the team.',
    );
    bed.hubs.autoJoin = [eventView()];
    clickButton(element(), 'Sign in again');
    await settle(harness.fixture);
    expect(queue.commands()).toEqual([]);
    expect(draft.changes()).toEqual([]);
    expect(localStorage.getItem(`gameboard.team.draft.${eventId}`)).toBeNull();
    expect(bed.sessions.token('team', eventId)).toBeNull();
    expect(url()).toBe(`/team/${eventId}/sign-in/${orangeId}`);
    expect(element().querySelector('app-team-sign-in')).not.toBeNull();
    expect(element().querySelector('[role=alertdialog]')).toBeNull();
  });

  it('signs in again from the team list when the phone never saw its team', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [];
    await go('');
    // The session was revoked before the phone saw its team (a tab opened again later)
    bed.hubs.last.started.resolve();
    bed.hubs.last.joined.resolve({ view: null, error: 'session.revoked' });
    await settle(harness.fixture);
    expect(element().querySelector('[role=alertdialog] .unsent')).toBeNull();
    bed.hubs.autoJoin = [eventView()];
    clickButton(element(), 'Sign in again');
    await settle(harness.fixture);
    expect(url()).toBe(`/team/${eventId}`);
    expect(element().querySelector('app-team-join')).not.toBeNull();
  });

  it('says on every screen which taps the server refused, until the team saw it', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [teamEventView({ phase: 'matchRunning', match: matchView([]) })];
    await go('');
    const queue = page(ScoreQueue);
    vi.spyOn(page(TeamContext), 'command').mockRejectedValue(
      new ApiError(400, { status: 400, code: 'score.locked' }),
    );
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e1' });
    await settle(harness.fixture);
    expect(textOf(element(), '.refused .title')).toBe('Not counted: scoring is locked right now.');
    // The match ended meanwhile: the waiting screen shows the notice too
    queue.add({ kind: 'score', matchId: 'i1', ruleId: 'r1', entryId: 'e2' });
    await bed.push(teamEventView({ phase: 'matchEnded', match: matchView([]) }), harness.fixture);
    expect(element().querySelector('app-team-waiting')).not.toBeNull();
    expect(textsOf(element(), '.refused .texts span')).toEqual([
      '2 entries not counted: scoring is locked right now.',
      'If something is missing, tell the referee.',
    ]);
    clickButton(element(), 'OK');
    await settle(harness.fixture);
    expect(element().querySelector('.refused')).toBeNull();
  });
});
