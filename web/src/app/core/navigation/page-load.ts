import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';
import { NavigationError, Router } from '@angular/router';

/** Loads an address as a new page (a token, so tests can replace the browser's navigation). */
export const PAGE_LOADER = new InjectionToken<(url: string) => void>('PAGE_LOADER', {
  providedIn: 'root',
  factory: () => {
    const location = inject(DOCUMENT).location;
    return (url) => location.assign(url);
  },
});

/**
 * The navigation error handler of the router. A failed navigation means the code of a screen could not be loaded
 * (the screens load on demand): the phone is offline, or an update of the server renamed the files of the app. The
 * address is then loaded as a new page, which shows the browser's offline page or the new build, instead of a tap
 * which does nothing. Not when the first navigation of the page fails: loading it again would fail again.
 */
export function loadPageOnNavigationError(error: NavigationError): void {
  if (inject(Router).navigated) inject(PAGE_LOADER)(error.url);
}
