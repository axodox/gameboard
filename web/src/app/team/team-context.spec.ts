import { TestBed } from '@angular/core/testing';
import { blueTeam, settle, TeamBed, teamEventView } from '../../testing/team';
import { eventId, eventView, team } from '../../testing/views';
import { ApiClient } from '../core/api/api-client';
import { ApiError } from '../core/api/api-error';
import { shownTimeoutMs, TeamContext } from './team-context';

describe('TeamContext', () => {
  let bed: TeamBed;
  let context: TeamContext;
  const base = `/api/events/${eventId}`;

  beforeEach(() => {
    bed = new TeamBed();
    context = bed.context;
  });

  afterEach(() => {
    bed.http.verify();
    vi.useRealTimers();
  });

  it('follows the public view until the phone signs in, then the team view', async () => {
    expect(context.view()).toBeNull();
    expect(context.others()).toEqual([]);
    expect(context.teamName()).toBe('');
    expect(context.teamId()).toBeNull();
    await bed.open(eventView());
    expect(context.event()).toBe(eventId);
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(context.token()).toBeNull();
    expect(context.team()).toBeNull();
    expect(context.others().map((t) => t.name)).toEqual(['Team Orange']);

    bed.hubs.autoJoin = [];
    const signingIn = context.signIn(team(), '111111');
    const request = bed.http.expectOne(`${base}/teams/${team().id}/sign-in`);
    expect(request.request.body).toEqual({ pin: '111111', deviceId: bed.sessions.deviceId() });
    request.flush({ token: 'new-token' });
    await signingIn;
    expect(context.token()).toBe('new-token');
    expect(context.teamName()).toBe('Team Orange');
    expect(context.teamId()).toBe(team().id);
    expect(bed.sessions.teamName(eventId)).toBe('Team Orange');

    await settle();
    bed.hubs.last.connect(teamEventView());
    await settle();
    expect(bed.hubs.last.token).toBe('new-token');
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'team']]);
    expect(context.team()!.name).toBe('Team Orange');
    expect(context.others()).toEqual([blueTeam()]);
  });

  it('remembers the team name of the view, and forgets the session on sign out', async () => {
    bed.signIn();
    await bed.open(teamEventView({ teams: [team({ name: 'Orange Crush' }), blueTeam()] }));
    expect(bed.sessions.teamName(eventId)).toBe('Orange Crush');
    expect(bed.sessions.teamId(eventId)).toBe(team().id);
    expect(context.teamId()).toBe(team().id);
    context.signOut();
    await settle();
    expect(context.token()).toBeNull();
    expect(bed.sessions.token('team', eventId)).toBeNull();
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
  });

  it('sets the PIN of a reset team, and creates a team with its request id', async () => {
    await bed.open(eventView());
    const setting = context.setPin(team(), '123456');
    const pin = bed.http.expectOne(`${base}/teams/${team().id}/pin`);
    expect(pin.request.body).toEqual({ pin: '123456', deviceId: bed.sessions.deviceId() });
    pin.flush({ token: 'pin-token' });
    await setting;
    expect(context.token()).toBe('pin-token');

    context.signOut();
    const request = { name: ' Green Team ', color: '#36D399', pin: '999999', members: [] };
    const creating = context.createTeam(request, 'create-1');
    const create = bed.http.expectOne(`${base}/teams`);
    expect(create.request.headers.get('X-Request-Id')).toBe('create-1');
    expect(create.request.body).toEqual({ ...request, deviceId: bed.sessions.deviceId() });
    create.flush({ teamId: 't3', token: 'create-token' });
    await creating;
    expect(context.token()).toBe('create-token');
    expect(context.teamName()).toBe('Green Team');
    expect(context.teamId()).toBe('t3');
  });

  it('sends team commands with the session and returns the revision', async () => {
    bed.signIn();
    await bed.open(teamEventView());
    const sent = context.command('PUT', '/members', { members: [] }, 'req-1');
    const request = bed.http.expectOne(`${base}/team/members`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.headers.get('Authorization')).toBe('Bearer team-token');
    expect(request.request.headers.get('X-Request-Id')).toBe('req-1');
    request.flush(null, { status: 204, statusText: 'No Content', headers: { 'X-Event-Version': '7' } });
    expect(await sent).toBe(7);
  });

  it('ends the connection when a command finds the session ended, and passes other errors on', async () => {
    bed.signIn();
    await bed.open(teamEventView());
    const refused = context.command('POST', '/x', null);
    bed.http
      .expectOne(`${base}/team/x`)
      .flush({ status: 400, code: 'score.locked' }, { status: 400, statusText: 'Bad Request' });
    await expect(refused).rejects.toMatchObject({ code: 'score.locked' });
    expect(context.live.state()).toBe('connected');

    const revoked = context.command('POST', '/x', null);
    bed.http
      .expectOne(`${base}/team/x`)
      .flush({ status: 401, code: 'session.revoked' }, { status: 401, statusText: 'Unauthorized' });
    await expect(revoked).rejects.toBeInstanceOf(ApiError);
    expect(context.live.state()).toBe('ended');
    expect(context.live.endedCode()).toBe('session.revoked');
  });

  it('ends with session.ended when the refusal has no code', async () => {
    bed.signIn();
    await bed.open(teamEventView());
    vi.spyOn(TestBed.inject(ApiClient), 'command').mockRejectedValue(new ApiError(401, null));
    await expect(context.command('POST', '/x', null)).rejects.toBeInstanceOf(ApiError);
    expect(context.live.endedCode()).toBe('session.ended');
  });

  it('waits for the first view', async () => {
    bed.signIn();
    let shown = false;
    void context.shown(1).then(() => (shown = true));
    await settle();
    expect(shown).toBe(false);
    await bed.open(teamEventView({ version: 1 }));
    expect(shown).toBe(true);
  });

  it('waits until the view shows a revision, or for a while at most', async () => {
    bed.signIn();
    await bed.open(teamEventView({ version: 5 }));
    await expect(context.shown(null)).resolves.toBeUndefined();
    await expect(context.shown(5)).resolves.toBeUndefined();

    let shown = false;
    void context.shown(200).then(() => (shown = true));
    await settle();
    expect(shown).toBe(false);
    await bed.push(teamEventView({ version: 200 }));
    expect(shown).toBe(true);

    vi.useFakeTimers();
    let timedOut = false;
    void context.shown(1000).then(() => (timedOut = true));
    await vi.advanceTimersByTimeAsync(shownTimeoutMs - 1);
    expect(timedOut).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(timedOut).toBe(true);
  });
});
