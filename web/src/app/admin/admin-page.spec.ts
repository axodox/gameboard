import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EventSummary } from '../core/api/models';
import { AdminPage } from './admin-page';

const summary = (overrides: Partial<EventSummary> = {}): EventSummary => ({
  id: 'e1',
  templateId: null,
  name: 'Friday team building',
  description: '',
  isActive: true,
  createdAt: '2026-12-06T10:00:00Z',
  plannedStart: new Date(2026, 11, 6, 17, 30).toISOString(),
  phase: 'matchRunning',
  finishedAt: null,
  winnerRevealedAt: null,
  archivedAt: null,
  teams: [
    { id: 't1', name: 'Team Orange', color: '#FF8A3D', total: 3040 },
    { id: 't2', name: 'Team Blue', color: '#3DA5FF', total: null },
  ],
  matchCount: 3,
  matchesPlayed: 1,
  ...overrides,
});

describe('AdminPage', () => {
  let http: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<AdminPage>>;
  let element: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AdminPage);
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => http.verify());

  const answer = async (body: object, status = 200) => {
    http.expectOne('/api/admin/events').flush(body, { status, statusText: 'x' });
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const text = (selector: string) =>
    Array.from(element.querySelectorAll(selector)).map((e) =>
      e.textContent?.trim().replace(/\s+/g, ' '),
    );

  it('lists the events with the links of their screens', async () => {
    await fixture.whenStable();
    expect(text('.note')).toContain('Loading…');
    await answer([
      summary(),
      summary({ id: 'e2', name: 'Old event', isActive: false, phase: 'revealed', teams: [] }),
    ]);

    expect(text('h3')).toEqual(['Friday team building', 'Old event']);
    expect(text('.phase')).toEqual(['Match running', 'Final results']);
    expect(text('.meta')).toEqual(['17:30', '17:30 · removed']);
    expect(text('.team .name')).toEqual(['Team Orange', 'Team Blue']);
    expect(text('.team b')).toEqual(['3,040']);
    expect(element.querySelectorAll('.removed').length).toBe(1);
    const links = Array.from(element.querySelectorAll('article')[0].querySelectorAll('a')).map(
      (a) => a.getAttribute('href'),
    );
    expect(links).toEqual(['/screen/e1', '/team/e1', '/referee/e1']);
  });

  it('says when there are no events', async () => {
    await answer([]);
    expect(text('.note')).toContain('No events yet.');
  });

  it('shows why the list could not be loaded, and loads it again', async () => {
    await answer({ status: 500, code: 'boom' }, 500);
    expect(text('[role=alert] span')).toEqual(['Something went wrong (boom). Try again.']);
    element.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    await answer([summary()]);
    expect(element.querySelector('[role=alert]')).toBeNull();
    expect(text('h3')).toEqual(['Friday team building']);
  });
});
