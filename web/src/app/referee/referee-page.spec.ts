import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { RefereeBed, refereeMatch, refereeView } from '../../testing/referee';
import { clickButton, settle, textOf } from '../../testing/team';
import { eventId, eventView } from '../../testing/views';
import { RefereeContext } from './referee-context';
import { RefereePage } from './referee-page';
import { refereeRoutes } from './referee.routes';

describe('RefereePage', () => {
  let bed: RefereeBed;
  let harness: RouterTestingHarness;
  const url = () => TestBed.inject(Router).url;
  const element = () => harness.routeNativeElement!;
  const go = async (path: string) => {
    await harness.navigateByUrl(`/referee/${eventId}${path}`);
    await settle(harness.fixture);
  };
  /** The context of the page (it provides its own). */
  const context = () => harness.routeDebugElement!.injector.get(RefereeContext);

  beforeEach(async () => {
    bed = new RefereeBed([{ path: 'referee/:event', children: refereeRoutes }]);
    harness = await RouterTestingHarness.create();
  });

  it('opens the sign in for a phone without a referee session, and only then', async () => {
    bed.hubs.autoJoin = [eventView()];
    await go('');
    expect(harness.routeDebugElement!.componentInstance).toBeInstanceOf(RefereePage);
    expect(url()).toBe(`/referee/${eventId}/sign-in`);
    expect(context().event()).toBe(eventId);
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(element().querySelector('app-referee-sign-in')).not.toBeNull();
    for (const path of ['/certify', '/agenda', '/other']) {
      await go(path);
      expect(url()).toBe(`/referee/${eventId}/sign-in`);
    }

    bed.signIn();
    bed.hubs.autoJoin = [refereeView()];
    await go('/agenda');
    await go('/sign-in');
    expect(url()).toBe(`/referee/${eventId}`);
  });

  it('switches between event control and the live match as the event goes on', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [];
    await go('');
    expect(textOf(element(), '.loading')).toBe('Loading…');
    bed.hubs.last.connect(refereeView());
    await settle(harness.fixture);
    expect(element().querySelector('app-referee-control')).not.toBeNull();
    const match = refereeMatch([]);
    await bed.push(refereeView({ phase: 'matchRunning', match }), harness.fixture);
    expect(element().querySelector('app-referee-live')).not.toBeNull();
    await bed.push(refereeView({ phase: 'matchPaused', match }), harness.fixture);
    expect(element().querySelector('app-referee-live')).not.toBeNull();
    await bed.push(
      refereeView({ phase: 'matchEnded', match: { ...match, status: 'ended' } }),
      harness.fixture,
    );
    expect(element().querySelector('app-referee-control')).not.toBeNull();

    await go('/certify');
    expect(element().querySelector('app-referee-certify')).not.toBeNull();
    await go('/agenda');
    expect(element().querySelector('app-referee-agenda')).not.toBeNull();
  });

  it('shows why a quick action failed over every screen, until OK', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [refereeView()];
    await go('');
    const tapped = context().tap('schedule', 'PUT', '/match/start-at-schedule', { on: false });
    await bed.refuse('PUT', '/match/start-at-schedule', 'match.noneToStart', harness.fixture);
    await tapped;
    expect(textOf(element(), '.notice .text')).toBe('There is no match to start right now.');
    clickButton(element(), 'OK');
    await settle(harness.fixture);
    expect(element().querySelector('.notice')).toBeNull();
  });

  it('signs in again after the session ended', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [refereeView()];
    await go('');
    bed.hubs.last.push('ended', 'session.revoked');
    await settle(harness.fixture);
    expect(textOf(element(), '[role=alertdialog]')).toContain(
      'Someone signed in as referee on another phone',
    );
    bed.hubs.autoJoin = [eventView({ isRefereePinSet: true })];
    clickButton(element(), 'Sign in again');
    await settle(harness.fixture);
    expect(bed.sessions.token('referee', eventId)).toBeNull();
    expect(url()).toBe(`/referee/${eventId}/sign-in`);
    expect(textOf(element(), 'h1')).toBe('Referee sign in');
  });

  it('returns to the certification after signing in again there', async () => {
    bed.signIn();
    bed.hubs.autoJoin = [refereeView()];
    await go('/certify');
    bed.hubs.last.push('ended', 'session.revoked');
    await settle(harness.fixture);
    bed.hubs.autoJoin = [eventView({ isRefereePinSet: true })];
    clickButton(element(), 'Sign in again');
    await settle(harness.fixture);
    expect(url()).toBe(`/referee/${eventId}/sign-in?then=certify`);
  });
});
