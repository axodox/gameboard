import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router, Routes } from '@angular/router';
import { SessionStore } from '../core/session/session-store';
import { MemberEditor } from './form/member-editor';
import { TeamForm } from './form/team-form';
import { TeamSignIn } from './join/team-sign-in';
import { TeamHome } from './team-home';
import { TeamPage } from './team-page';

function eventOf(route: ActivatedRouteSnapshot): string {
  return route.pathFromRoot.find((r) => r.params['event'])!.params['event'] as string;
}

/**
 * Screens for a phone which is signed in (the team edit), or for one which is not (sign in, team setup): opened
 * otherwise (a reload, a link, the browser's back button), they lead to the controller's start screen.
 */
function signedIn(expected: boolean): CanActivateFn {
  return (route) => {
    const event = eventOf(route);
    return (
      (inject(SessionStore).token('team', event) !== null) === expected ||
      inject(Router).createUrlTree(['/team', event])
    );
  };
}

/** The screens of the team controller, under `/team/:event`. */
export const teamRoutes: Routes = [
  {
    path: '',
    component: TeamPage,
    children: [
      { path: '', component: TeamHome },
      { path: 'sign-in/:team', component: TeamSignIn, canActivate: [signedIn(false)] },
      { path: 'new', component: TeamForm, data: { mode: 'create' }, canActivate: [signedIn(false)] },
      {
        path: 'new/member/:member',
        component: MemberEditor,
        data: { mode: 'create' },
        canActivate: [signedIn(false)],
      },
      { path: 'edit', component: TeamForm, data: { mode: 'edit' }, canActivate: [signedIn(true)] },
      {
        path: 'edit/member/:member',
        component: MemberEditor,
        data: { mode: 'edit' },
        canActivate: [signedIn(true)],
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
