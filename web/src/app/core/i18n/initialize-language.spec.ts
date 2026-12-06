import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { I18n } from './i18n';
import { initializeLanguage, settingsTimeoutMs } from './initialize-language';

describe('initializeLanguage', () => {
  let http: HttpTestingController;
  let i18n: I18n;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const run = () => TestBed.runInInjectionContext(() => initializeLanguage());

  it("starts with the device's choice without asking the server", async () => {
    localStorage.setItem('gameboard.language', 'hu');
    await run();
    expect(i18n.language()).toBe('hu');
  });

  it('starts with the default language of the settings', async () => {
    const done = run();
    http.expectOne('/api/client-settings').flush({ defaultLanguage: 'hu' });
    await done;
    expect(i18n.language()).toBe('hu');
    expect(i18n.deviceChoice()).toBeNull();
  });

  it('starts in English when the settings name another language', async () => {
    const done = run();
    http.expectOne('/api/client-settings').flush({ defaultLanguage: 'de' });
    await done;
    expect(i18n.language()).toBe('en');
  });

  it('starts in English when the server does not answer', async () => {
    const done = run();
    http.expectOne('/api/client-settings').error(new ProgressEvent('error'));
    await done;
    expect(i18n.language()).toBe('en');
  });

  it('does not wait long for the settings', async () => {
    vi.useFakeTimers();
    const done = run();
    const request = http.expectOne('/api/client-settings');
    await vi.advanceTimersByTimeAsync(settingsTimeoutMs);
    await done;
    expect(request.cancelled).toBe(true);
    expect(i18n.language()).toBe('en');
  });
});
