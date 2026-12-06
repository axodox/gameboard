import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { ClientSettings } from '../api/models';
import { I18n, isLanguage, Language } from './i18n';

/** How long the app waits for the default language before it starts in English. */
export const settingsTimeoutMs = 3000;

/**
 * Runs before the app starts (`provideAppInitializer`): picks the device's language, or else asks the server for
 * the default of the settings window, so the first screen is already in the right language.
 */
export async function initializeLanguage(): Promise<void> {
  const i18n = inject(I18n);
  const http = inject(HttpClient);
  let language: Language = 'en';
  if (!i18n.deviceChoice()) {
    try {
      const settings = await firstValueFrom(
        http.get<ClientSettings>('/api/client-settings').pipe(timeout(settingsTimeoutMs)),
      );
      if (isLanguage(settings.defaultLanguage)) language = settings.defaultLanguage;
    } catch {
      // No answer in time: English, the page should not wait for it
    }
  }
  i18n.initialize(language);
}
