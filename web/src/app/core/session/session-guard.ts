import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session-store';

/** The event id of a route under `/:role/:event`. */
export function eventOf(route: ActivatedRouteSnapshot): string {
  return route.pathFromRoot.find((r) => r.params['event'])!.params['event'] as string;
}

/**
 * Screens for a phone which is signed in to the event as `role` (or which is not, `signedIn` false): opened otherwise
 * (a reload, a link, the browser's back button), they lead to the address `redirect` gives for the event.
 */
export function sessionGuard(
  role: 'team' | 'referee',
  signedIn: boolean,
  redirect: (event: string) => readonly string[],
): CanActivateFn {
  return (route) => {
    const event = eventOf(route);
    return (
      (inject(SessionStore).token(role, event) !== null) === signedIn ||
      inject(Router).createUrlTree([...redirect(event)])
    );
  };
}
