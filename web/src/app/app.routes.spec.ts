import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FakeRenderer, ManualFrames } from '../testing/effects';
import { FakeHubs } from '../testing/fake-hub';
import { eventId } from '../testing/views';
import { AdminLibrary } from './admin/library/admin-library';
import { routes } from './app.routes';
import { HUB_FACTORY } from './core/live/hub';
import { KitPage } from './kit/kit-page';
import { NotFound } from './not-found/not-found';
import { RefereePage } from './referee/referee-page';
import { ANIMATION_FRAMES, EFFECTS_RENDERER } from './screen/effects/screen-effects';
import { ScreenPage } from './screen/screen-page';
import { TeamPage } from './team/team-page';

describe('routes', () => {
  let harness: RouterTestingHarness;
  let hubs: FakeHubs;

  beforeEach(async () => {
    localStorage.clear();
    hubs = new FakeHubs();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: HUB_FACTORY, useValue: hubs.factory },
        // The big screen's effects on a fake renderer: jsdom has no canvas
        { provide: EFFECTS_RENDERER, useValue: async () => new FakeRenderer() },
        { provide: ANIMATION_FRAMES, useValue: new ManualFrames() },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => TestBed.inject(HttpTestingController).match(() => true));

  it('opens the games and events page by default', async () => {
    expect(await harness.navigateByUrl('/', AdminLibrary)).toBeInstanceOf(AdminLibrary);
    expect(TestBed.inject(Router).url).toBe('/admin');
  });

  it('opens the big screen and the phones of an event', async () => {
    await harness.navigateByUrl(`/screen/${eventId}`, ScreenPage);
    expect(hubs.last.joins).toEqual([]);
    await harness.navigateByUrl(`/team/${eventId}`, TeamPage);
    expect(harness.routeNativeElement!.querySelector('app-team-join')).not.toBeNull();
    // Without a referee session the phone signs in first
    await harness.navigateByUrl(`/referee/${eventId}`, RefereePage);
    expect(TestBed.inject(Router).url).toBe(`/referee/${eventId}/sign-in`);
    expect(harness.routeNativeElement!.querySelector('app-referee-sign-in')).not.toBeNull();
  });

  it('opens the UI kit', async () => {
    await harness.navigateByUrl('/kit', KitPage);
  });

  it('shows not found for other addresses and broken event links', async () => {
    await harness.navigateByUrl('/other', NotFound);
    await harness.navigateByUrl('/screen/not-an-id', NotFound);
    await harness.navigateByUrl('/team', NotFound);
    expect(hubs.made.length).toBe(0);
  });
});
