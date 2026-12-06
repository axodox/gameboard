import { TestBed } from '@angular/core/testing';
import { SessionStore } from '../core/session/session-store';
import { AdminBed, offline, refusal } from '../../testing/admin';
import { AdminSession } from './admin-session';

describe('AdminSession', () => {
  let bed: AdminBed;
  let session: AdminSession;

  beforeEach(() => {
    bed = new AdminBed();
  });

  const create = () => (session = bed.session);

  it('is read only without a stored session, unlocked with one', () => {
    create();
    expect(session.token()).toBeNull();
    expect(session.unlocked()).toBe(false);
  });

  it('follows the session other tabs store or forget', () => {
    create();
    TestBed.inject(SessionStore).save('admin', undefined, 't2');
    window.dispatchEvent(new StorageEvent('storage', { key: 'gameboard.session.admin' }));
    expect(session.token()).toBe('t2');
    window.dispatchEvent(new StorageEvent('storage', { key: 'gameboard.language' }));
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(session.unlocked()).toBe(false);
  });

  it('asks the server whether the admin PIN is set', async () => {
    create();
    bed.api.on('GET /api/admin/pin', { isSet: false });
    expect(await session.checkPin()).toBe(false);
    expect(session.pinSet()).toBe(false);
  });

  describe('firstRun', () => {
    it('asks once, then knows', async () => {
      create();
      bed.api.on('GET /api/admin/pin', { isSet: true });
      expect(await session.firstRun()).toBe(false);
      expect(await session.firstRun()).toBe(false);
      expect(bed.api.sent('GET /api/admin/pin').length).toBe(1);
    });

    it('is a first run without a PIN', async () => {
      create();
      bed.api.on('GET /api/admin/pin', { isSet: false });
      expect(await session.firstRun()).toBe(true);
    });

    it('counts an unknown answer as no', async () => {
      create();
      bed.api.on('GET /api/admin/pin', offline());
      expect(await session.firstRun()).toBe(false);
      expect(session.pinSet()).toBeNull();
    });
  });

  describe('verify', () => {
    it('does nothing without a session', async () => {
      create();
      await session.verify();
      expect(bed.api.calls).toEqual([]);
    });

    it('keeps a valid session', async () => {
      bed.unlock();
      create();
      bed.api.on('GET /api/admin/session', {});
      await session.verify();
      expect(bed.api.calls[0].options).toEqual({ token: 'admin-token' });
      expect(session.unlocked()).toBe(true);
    });

    it('locks the page when the session ended', async () => {
      bed.unlock();
      create();
      bed.api.on('GET /api/admin/session', refusal('session.ended', 401));
      await session.verify();
      expect(session.unlocked()).toBe(false);
      expect(session.sessionEnded()).toBe(true);
    });

    it('keeps the session when the server cannot be reached', async () => {
      bed.unlock();
      create();
      bed.api.on('GET /api/admin/session', offline());
      await session.verify();
      expect(session.unlocked()).toBe(true);
      expect(session.sessionEnded()).toBe(false);
    });
  });

  it('unlocks with the PIN, and an unlock after an ended session clears the note', async () => {
    bed.unlock();
    create();
    bed.api.on('GET /api/admin/session', refusal('session.ended', 401));
    await session.verify();
    bed.api.on('POST /api/admin/sign-in', { token: 'new-token' });
    await session.unlock('246810');
    expect(bed.api.sent('POST /api/admin/sign-in')[0].body).toEqual({ pin: '246810' });
    expect(session.token()).toBe('new-token');
    expect(session.sessionEnded()).toBe(false);
  });

  describe('setPin', () => {
    it('sets the first PIN and unlocks', async () => {
      create();
      bed.api.on('POST /api/admin/pin', { token: 'first-token' });
      await session.setPin('246810');
      expect(session.token()).toBe('first-token');
      expect(session.pinSet()).toBe(true);
    });

    it('signs in when the same PIN was set meanwhile', async () => {
      create();
      bed.api.on('POST /api/admin/pin', refusal('pin.alreadySet', 409));
      bed.api.on('POST /api/admin/sign-in', { token: 'signed-in' });
      await session.setPin('246810');
      expect(session.token()).toBe('signed-in');
      expect(session.pinSet()).toBe(true);
    });

    it('says the PIN was set elsewhere when another one was', async () => {
      create();
      const taken = refusal('pin.alreadySet', 409);
      bed.api.on('POST /api/admin/pin', taken);
      bed.api.on('POST /api/admin/sign-in', refusal('pin.wrong'));
      await expect(session.setPin('246810')).rejects.toBe(taken);
      expect(session.pinSet()).toBe(true);
      expect(session.unlocked()).toBe(false);
    });

    it('passes other failures on', async () => {
      create();
      const failure = offline();
      bed.api.on('POST /api/admin/pin', failure);
      await expect(session.setPin('246810')).rejects.toBe(failure);
      bed.api.on('POST /api/admin/pin', new Error('broken'));
      await expect(session.setPin('246810')).rejects.toThrow('broken');
      expect(session.pinSet()).toBeNull();
    });
  });

  it('locks: the session is forgotten', () => {
    bed.unlock();
    create();
    session.lock();
    expect(session.unlocked()).toBe(false);
    expect(TestBed.inject(SessionStore).token('admin')).toBeNull();
  });

  describe('requests', () => {
    beforeEach(() => {
      bed.unlock();
      create();
    });

    it('reads with the session', async () => {
      bed.api.on('GET /api/admin/events/e1', { id: 'e1' });
      expect(await session.read('/api/admin/events/e1')).toEqual({ id: 'e1' });
      expect(bed.api.calls[0].options).toEqual({ token: 'admin-token' });
    });

    it('sends changes with the session and the request id', async () => {
      bed.api.on('POST /x', 'posted').on('PUT /x', 'put').on('DELETE /x', 'deleted');
      expect(await session.run('POST', '/x', { a: 1 }, 'r1')).toBe('posted');
      expect(await session.run('PUT', '/x', { a: 2 })).toBe('put');
      expect(await session.run('DELETE', '/x')).toBe('deleted');
      expect(bed.api.calls.map((call) => [call.method, call.body, call.options])).toEqual([
        ['POST', { a: 1 }, { token: 'admin-token', requestId: 'r1' }],
        ['PUT', { a: 2 }, { token: 'admin-token', requestId: undefined }],
        ['DELETE', undefined, { token: 'admin-token', requestId: undefined }],
      ]);
    });

    it('sends commands of events and gives their revision', async () => {
      bed.api.on('POST /api/admin/events/e1/agenda', 7);
      expect(await session.command('POST', '/api/admin/events/e1/agenda', {}, 'r2')).toBe(7);
      expect(bed.api.calls[0].options).toEqual({ token: 'admin-token', requestId: 'r2' });
    });

    it('reads and saves documents with the tags of their versions', async () => {
      bed.api.on('GET /g', { id: 'g' }).on('PUT /g', { id: 'g' });
      bed.api.tag('GET /g', '"v1"').tag('PUT /g', '"v2"');
      expect(await session.readDocument('/g')).toEqual({ body: { id: 'g' }, etag: '"v1"' });
      expect(await session.saveDocument('/g', { id: 'g' }, 'r3', '"v1"')).toBe('"v2"');
      expect(bed.api.calls.map((call) => [call.method, call.options])).toEqual([
        ['GET', { token: 'admin-token' }],
        ['PUT', { token: 'admin-token', requestId: 'r3', ifMatch: '"v1"' }],
      ]);
    });

    it('locks the page when a request finds the session ended', async () => {
      const ended = refusal('session.ended', 401);
      bed.api.on('GET /r', ended).on('POST /c', ended).on('PUT /w', ended);
      await expect(session.read('/r')).rejects.toBe(ended);
      expect(session.sessionEnded()).toBe(true);
      bed.unlock();
      window.dispatchEvent(new StorageEvent('storage', { key: 'gameboard.session.admin' }));
      await expect(session.command('POST', '/c', {}, 'r')).rejects.toBe(ended);
      expect(session.unlocked()).toBe(false);
      bed.unlock();
      window.dispatchEvent(new StorageEvent('storage', { key: 'gameboard.session.admin' }));
      await expect(session.run('PUT', '/w')).rejects.toBe(ended);
      expect(session.unlocked()).toBe(false);
    });

    it('keeps the session on other refusals', async () => {
      bed.api.on('DELETE /x', refusal('event.running'));
      await expect(session.run('DELETE', '/x')).rejects.toMatchObject({ code: 'event.running' });
      expect(session.unlocked()).toBe(true);
    });
  });
});
