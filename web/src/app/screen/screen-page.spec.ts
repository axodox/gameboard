import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeHubs } from '../../testing/fake-hub';
import { eventId, eventView, team } from '../../testing/views';
import { HUB_FACTORY } from '../core/live/hub';
import { ScreenPage } from './screen-page';

describe('ScreenPage', () => {
  let hubs: FakeHubs;
  let fixture: ReturnType<typeof TestBed.createComponent<ScreenPage>>;
  let element: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    hubs = new FakeHubs();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: HUB_FACTORY, useValue: hubs.factory }],
    });
    fixture = TestBed.createComponent(ScreenPage);
    element = fixture.nativeElement as HTMLElement;
  });

  const open = async (view = eventView()) => {
    hubs.autoJoin = [view];
    fixture.componentRef.setInput('event', eventId);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const text = (selector: string) =>
    Array.from(element.querySelectorAll(selector)).map((e) => e.textContent?.trim());

  it('follows the event in the screen view, without a session', async () => {
    await open();
    expect(hubs.last.token).toBeNull();
    expect(hubs.last.joins).toEqual([['Join', eventId, 'screen']]);
  });

  it('shows the event, its teams and members, and the agenda', async () => {
    await open();
    expect(text('h1')).toEqual(['Friday team building']);
    expect(text('header p')).toEqual(['Three rounds of games.']);
    expect(text('h2')).toEqual(['Team Orange']);
    expect(text('.count')).toEqual(['2 members']);
    expect(text('.member .name')).toEqual(['Anna', 'Bence']);
    expect(text('.avatar')).toEqual(['A', 'B']);
    expect(element.querySelectorAll('.member.off').length).toBe(1);
    expect(text('.item .title')).toEqual(['Match 1 · Quick race', 'Break']);
    expect(text('footer')).toEqual(['Before the event']);
  });

  it('paints the colors of the teams from their sides', async () => {
    await open(eventView({ teams: [] }));
    const stage = () => element.querySelector<HTMLElement>('app-hud-stage')!.style.background;
    expect(stage()).toContain('#262D3B40');
    expect(text('.empty')).toEqual(['No teams yet. Scan the team QR code to create one.']);

    hubs.last.push(
      'view',
      eventView({
        version: 2,
        teams: [team(), team({ id: 'b', name: 'Team Blue', color: '#3DA5FF' })],
      }),
    );
    await fixture.whenStable();
    expect(stage()).toContain('#FF8A3D40');
    expect(stage()).toContain('#3DA5FF40');
  });

  it('greys out played items and leaves out an empty description', async () => {
    const view = eventView({ description: '', phase: 'break' });
    view.agenda[0].status = 'done';
    await open(view);
    expect(element.querySelector('header p')).toBeNull();
    expect(element.querySelectorAll('.item.done').length).toBe(1);
    expect(text('footer')).toEqual(['Break']);
  });

  it('shows the Reconnecting popup when the connection is lost', async () => {
    await open();
    hubs.last.close();
    await fixture.whenStable();
    expect(element.querySelector('app-connection-overlay')?.classList.contains('screen')).toBe(
      true,
    );
    expect(text('#live-title')).toEqual(['Reconnecting…']);
    // The scores stay visible underneath
    expect(text('h1')).toEqual(['Friday team building']);
  });

  it('starts over when the address names another event', async () => {
    await open();
    const other = 'a1b2c3d4-0000-4000-8000-0000000000ff';
    fixture.componentRef.setInput('event', other);
    await fixture.whenStable();
    expect(hubs.made.length).toBe(2);
    expect(hubs.last.joins).toEqual([['Join', other, 'screen']]);
  });
});
