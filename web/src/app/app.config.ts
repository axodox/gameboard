import { provideHttpClient, withFetch } from '@angular/common/http';
import {
  ApplicationConfig,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withNavigationErrorHandler,
} from '@angular/router';
import { routes } from './app.routes';
import { initializeLanguage } from './core/i18n/initialize-language';
import { loadPageOnNavigationError } from './core/navigation/page-load';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Route parameters and data become the inputs of the screens (e.g. `event`)
    provideRouter(
      routes,
      withComponentInputBinding(),
      // A screen which cannot be loaded (offline, or the app was updated) is loaded as a page instead
      withNavigationErrorHandler(loadPageOnNavigationError),
    ),
    provideHttpClient(withFetch()),
    provideAppInitializer(initializeLanguage),
  ],
};
