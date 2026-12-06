import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FakeHubs } from '../testing/fake-hub';
import { eventId } from '../testing/views';
import { AdminPage } from './admin/admin-page';
import { routes } from './app.routes';
import { ControllerPage } from './controller/controller-page';
import { HUB_FACTORY } from './core/live/hub';
import { KitPage } from './kit/kit-page';
import { NotFound } from './not-found/not-found';
import { ScreenPage } from './screen/screen-page';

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
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => TestBed.inject(HttpTestingController).match(() => true));

  it('opens the games and events page by default', async () => {
    expect(await harness.navigateByUrl('/', AdminPage)).toBeInstanceOf(AdminPage);
    expect(TestBed.inject(Router).url).toBe('/admin');
  });

  it('opens the big screen and the phones of an event', async () => {
    await harness.navigateByUrl(`/screen/${eventId}`, ScreenPage);
    expect(hubs.last.joins).toEqual([]);
    const team = await harness.navigateByUrl(`/team/${eventId}`, ControllerPage);
    expect(team.role()).toBe('team');
    expect(team.event()).toBe(eventId);
    const referee = await harness.navigateByUrl(`/referee/${eventId}`, ControllerPage);
    expect(referee.role()).toBe('referee');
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
