import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig } from './app.config';
import { I18n } from './core/i18n/i18n';

describe('appConfig', () => {
  it('picks the language before the app starts', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    const init = TestBed.inject(ApplicationInitStatus);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/client-settings')
      .flush({ defaultLanguage: 'hu' });
    await init.donePromise;
    expect(TestBed.inject(I18n).language()).toBe('hu');
  });
});
