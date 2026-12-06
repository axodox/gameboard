import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeHubs } from '../../testing/fake-hub';
import { eventId, eventView, team } from '../../testing/views';
import { HUB_FACTORY } from '../core/live/hub';
import { SessionStore } from '../core/session/session-store';
import { ControllerPage } from './controller-page';

describe('ControllerPage', () => {
  let hubs: FakeHubs;
  let fixture: ReturnType<typeof TestBed.createComponent<ControllerPage>>;
  let element: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    hubs = new FakeHubs();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: HUB_FACTORY, useValue: hubs.factory }],
    });
    fixture = TestBed.createComponent(ControllerPage);
    element = fixture.nativeElement as HTMLElement;
  });

  const open = async (role: 'team' | 'referee') => {
    fixture.componentRef.setInput('event', eventId);
    fixture.componentRef.setInput('role', role);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();

  it('follows the public view until the phone signs in', async () => {
    await open('team');
    expect(text('.loading')).toBe('Loading…');
    hubs.last.connect(eventView());
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(text('.sub')).toBe('Friday team building · Team');
    expect(text('h1')).toBe('Friday team building');
    expect(element.querySelector('.signed-in')).toBeNull();
    expect(text('.card')).toContain('The team controller is being built');
  });

  it('follows the team view with the stored session', async () => {
    TestBed.inject(SessionStore).save('team', eventId, 'team-token');
    hubs.autoJoin = [eventView({ role: 'team', teamId: team().id })];
    await open('team');
    expect(hubs.last.token).toBe('team-token');
    expect(hubs.last.joins).toEqual([['Join', eventId, 'team']]);
    expect(text('h1')).toBe('Team Orange');
    expect(text('.signed-in')).toBe('Signed in as Team Orange');
  });

  it('follows the referee view with the stored session', async () => {
    TestBed.inject(SessionStore).save('referee', eventId, 'referee-token');
    hubs.autoJoin = [eventView({ role: 'referee' })];
    await open('referee');
    expect(hubs.last.joins).toEqual([['Join', eventId, 'referee']]);
    expect(text('.sub')).toBe('Friday team building · Referee');
    expect(text('.signed-in')).toBe('Signed in as referee');
    expect(text('.card')).toContain('The referee controls are being built');
  });

  it('signs out when signed in on another phone, and follows the public view again', async () => {
    const sessions = TestBed.inject(SessionStore);
    sessions.save('team', eventId, 'team-token');
    hubs.autoJoin = [eventView({ role: 'team', teamId: team().id }), eventView()];
    await open('team');
    hubs.last.push('ended', 'session.revoked');
    await fixture.whenStable();
    expect(text('#live-title')).toBe('Signed in on another phone');
    expect(text('#live-text')).toContain('Team Orange was opened on another phone');

    element.querySelector<HTMLButtonElement>('button.action')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(sessions.token('team', eventId)).toBeNull();
    expect(hubs.last.token).toBeNull();
    expect(hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
  });

  it('names the team when the session was revoked before the phone got a view, as it was last seen', async () => {
    const sessions = TestBed.inject(SessionStore);
    sessions.save('team', eventId, 'team-token');
    hubs.autoJoin = [eventView({ role: 'team', teamId: team().id })];
    await open('team');
    expect(sessions.teamName(eventId)).toBe('Team Orange');

    // Reloaded with the revoked session (a browser restoring a discarded tab)
    fixture.destroy();
    fixture = TestBed.createComponent(ControllerPage);
    element = fixture.nativeElement as HTMLElement;
    hubs.autoJoin = [];
    await open('team');
    hubs.last.started.resolve();
    hubs.last.joined.resolve({ view: null, error: 'session.revoked' });
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(text('#live-text')).toMatch(/^Team Orange was opened on another phone/);
  });

  it('words the popup without a name when the phone never saw its team', async () => {
    TestBed.inject(SessionStore).save('team', eventId, 'team-token');
    await open('team');
    hubs.last.started.resolve();
    hubs.last.joined.resolve({ view: null, error: 'session.revoked' });
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(text('#live-text')).toMatch(/^This team was opened on another phone/);
  });
});
