import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeHubs } from '../../testing/fake-hub';
import { eventId, eventView } from '../../testing/views';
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

  const settle = async () => {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const open = async () => {
    fixture.componentRef.setInput('event', eventId);
    await settle();
  };
  const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();

  it('follows the public view until the phone signs in', async () => {
    await open();
    expect(text('.loading')).toBe('Loading…');
    expect(text('.sub')).toBe('Gameboard · Referee');
    hubs.last.connect(eventView());
    await settle();
    expect(hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
    expect(text('.sub')).toBe('Friday team building · Referee');
    expect(text('h1')).toBe('Friday team building');
    expect(element.querySelector('.signed-in')).toBeNull();
    expect(text('.card')).toContain('The referee controls are being built');
  });

  it('follows the referee view with the stored session, and signs out when it ends', async () => {
    const sessions = TestBed.inject(SessionStore);
    sessions.save('referee', eventId, 'referee-token');
    hubs.autoJoin = [eventView({ role: 'referee' }), eventView()];
    await open();
    expect(hubs.last.token).toBe('referee-token');
    expect(hubs.last.joins).toEqual([['Join', eventId, 'referee']]);
    expect(text('.signed-in')).toBe('Signed in as referee');

    hubs.last.push('ended', 'session.revoked');
    await fixture.whenStable();
    expect(text('#live-title')).toBe('Signed in on another phone');
    element.querySelector<HTMLButtonElement>('button.action')!.click();
    await settle();
    expect(sessions.token('referee', eventId)).toBeNull();
    expect(hubs.last.token).toBeNull();
    expect(hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
  });
});
