import { TestBed } from '@angular/core/testing';
import { isId } from '../ids';
import { SessionStore } from './session-store';

describe('SessionStore', () => {
  let sessions: SessionStore;

  beforeEach(() => {
    localStorage.clear();
    sessions = TestBed.inject(SessionStore);
  });

  it('creates the device id once and keeps it', () => {
    const id = sessions.deviceId();
    expect(isId(id)).toBe(true);
    expect(sessions.deviceId()).toBe(id);
    expect(localStorage.getItem('gameboard.device')).toBe(id);
  });

  it('keeps a token per event and role, and the admin token per browser', () => {
    sessions.save('team', 'e1', 'team-token');
    sessions.save('referee', 'e1', 'referee-token');
    sessions.save('admin', undefined, 'admin-token');

    expect(sessions.token('team', 'e1')).toBe('team-token');
    expect(sessions.token('team', 'e2')).toBeNull();
    expect(sessions.token('referee', 'e1')).toBe('referee-token');
    expect(sessions.token('admin')).toBe('admin-token');
    expect(localStorage.getItem('gameboard.session.team.e1')).toBe('team-token');
    expect(localStorage.getItem('gameboard.session.admin')).toBe('admin-token');

    sessions.forget('team', 'e1');
    sessions.forget('admin');
    expect(sessions.token('team', 'e1')).toBeNull();
    expect(sessions.token('admin')).toBeNull();
    expect(sessions.token('referee', 'e1')).toBe('referee-token');
  });

  it('remembers the team signed in, until the team signs out', () => {
    expect(sessions.teamName('e1')).toBeNull();
    expect(sessions.teamId('e1')).toBeNull();
    sessions.save('team', 'e1', 'team-token');
    sessions.saveTeam('e1', { id: 't1', name: 'Team Orange' });
    expect(sessions.teamName('e1')).toBe('Team Orange');
    expect(sessions.teamId('e1')).toBe('t1');
    expect(sessions.teamName('e2')).toBeNull();

    sessions.forget('referee', 'e1');
    expect(sessions.teamName('e1')).toBe('Team Orange');
    sessions.forget('team', 'e1');
    expect(sessions.teamName('e1')).toBeNull();
    expect(sessions.teamId('e1')).toBeNull();
  });
});
