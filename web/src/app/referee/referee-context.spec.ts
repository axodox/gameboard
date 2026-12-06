import { TestBed } from '@angular/core/testing';
import { RefereeBed, refereeView } from '../../testing/referee';
import { settle } from '../../testing/team';
import { eventId, eventView } from '../../testing/views';
import { ApiClient } from '../core/api/api-client';
import { ApiError } from '../core/api/api-error';
import { CommandId } from '../core/api/command-id';
import { RefereeContext } from './referee-context';

describe('RefereeContext', () => {
  let bed: RefereeBed;
  let context: RefereeContext;
  const base = `/api/events/${eventId}/referee`;

  beforeEach(() => {
    bed = new RefereeBed();
    context = bed.context;
  });

  afterEach(() => bed.http.verify());

  it('follows the public view until the phone signs in, then the referee view', async () => {
    await bed.open(eventView());
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(context.view()).not.toBeNull();
    expect(context.referee()).toBeNull();

    bed.hubs.autoJoin = [refereeView()];
    const signingIn = context.signIn('999999');
    const request = bed.http.expectOne(`${base}/sign-in`);
    expect(request.request.body).toEqual({ pin: '999999', deviceId: bed.sessions.deviceId() });
    request.flush({ token: 'referee-token' });
    await signingIn;
    await settle();
    expect(bed.sessions.token('referee', eventId)).toBe('referee-token');
    expect(bed.hubs.last.token).toBe('referee-token');
    expect(bed.hubs.last.joins).toEqual([['Join', eventId, 'referee']]);
    expect(context.referee()!.role).toBe('referee');
  });

  it('sets the referee PIN, which signs the phone in', async () => {
    await bed.open(eventView());
    const setting = context.setPin('123456');
    const request = bed.http.expectOne(`${base}/pin`);
    expect(request.request.body).toEqual({ pin: '123456', deviceId: bed.sessions.deviceId() });
    request.flush({ token: 'pin-token' });
    await setting;
    expect(context.token()).toBe('pin-token');
  });

  it('runs a quick action once at a time, until the view shows it', async () => {
    bed.signIn();
    await bed.open(refereeView());
    const first = context.tap('approve', 'PUT', '/teams/t1/approval', { approved: true });
    expect(context.isBusy('approve')).toBe(true);
    expect(await context.tap('approve', 'PUT', '/teams/t1/approval', { approved: true })).toBe(
      false,
    );
    const request = await bed.run('PUT', '/teams/t1/approval', refereeView());
    expect(request.request.body).toEqual({ approved: true });
    expect(request.request.headers.get('Authorization')).toBe('Bearer referee-token');
    expect(await first).toBe(true);
    expect(context.isBusy('approve')).toBe(false);
    expect(context.notice()).toBeNull();
  });

  it('says why a quick action failed until it is dismissed or the next one succeeds', async () => {
    bed.signIn();
    await bed.open(refereeView());
    const tapped = context.tap('schedule', 'PUT', '/match/start-at-schedule');
    await bed.refuse('PUT', '/match/start-at-schedule', 'match.noneToStart');
    expect(await tapped).toBe(false);
    expect(context.notice()).toBe('There is no match to start right now.');
    context.dismissNotice();
    expect(context.notice()).toBeNull();

    const failed = context.tap('undo', 'DELETE', '/claims/e1');
    await bed.refuse('DELETE', '/claims/e1', 'claim.notDecided');
    await failed;
    const next = context.tap('undo', 'DELETE', '/claims/e1');
    await bed.run('DELETE', '/claims/e1', refereeView());
    await next;
    expect(context.notice()).toBeNull();
  });

  it('confirms a command on the sheet, with one request id for its retries', async () => {
    bed.signIn();
    await bed.open(refereeView());
    const confirmed = context.confirm(
      { title: 'Finish?', detail: 'For good.', slideLabel: 'Slide to finish' },
      'POST',
      '/finish',
    );
    expect(bed.sheet.title).toBe('Finish?');
    const api = TestBed.inject(ApiClient);
    const command = vi.spyOn(api, 'command').mockRejectedValueOnce(new ApiError(0, null));
    await bed.confirmation.confirm();
    expect(bed.confirmation.error()).toContain('No connection');
    const firstId = command.mock.calls[0][3]!.requestId;
    command.mockRestore();

    const sliding = bed.confirmation.confirm();
    const request = bed.expect('POST', '/finish');
    expect(request.request.headers.get('X-Request-Id')).toBe(firstId);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await sliding;
    expect(await confirmed).toBe(true);
  });

  it('sends a command of a slider of the screen; a refused one gets a new id next time', async () => {
    bed.signIn();
    await bed.open(refereeView());
    const id = new CommandId();
    const sending = context.send(id, 'PUT', '/claims/e1', { approve: true });
    const refused = bed.expect('PUT', '/claims/e1');
    const firstId = refused.request.headers.get('X-Request-Id');
    refused.flush(
      { status: 400, code: 'claim.decided' },
      { status: 400, statusText: 'Bad Request' },
    );
    await expect(sending).rejects.toMatchObject({ code: 'claim.decided' });

    const again = context.send(id, 'PUT', '/claims/e1', { approve: true });
    const retry = bed.expect('PUT', '/claims/e1');
    expect(retry.request.headers.get('X-Request-Id')).not.toBe(firstId);
    retry.flush(null, { status: 204, statusText: 'No Content' });
    await again;
  });

  it('sends the same command of a slider again with a new id once it ran (approve, undo, approve)', async () => {
    bed.signIn();
    await bed.open(refereeView());
    const id = new CommandId();
    const first = context.send(id, 'PUT', '/claims/e1', { approve: true });
    const ran = bed.expect('PUT', '/claims/e1');
    const firstId = ran.request.headers.get('X-Request-Id');
    ran.flush(null, { status: 204, statusText: 'No Content' });
    await first;

    const second = context.send(id, 'PUT', '/claims/e1', { approve: true });
    const again = bed.expect('PUT', '/claims/e1');
    expect(again.request.headers.get('X-Request-Id')).not.toBe(firstId);
    again.flush(null, { status: 204, statusText: 'No Content' });
    await second;
  });
});
