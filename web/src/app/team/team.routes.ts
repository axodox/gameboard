import { Routes } from '@angular/router';
import { sessionGuard } from '../core/session/session-guard';
import { MemberEditor } from './form/member-editor';
import { TeamForm } from './form/team-form';
import { TeamSignIn } from './join/team-sign-in';
import { TeamHome } from './team-home';
import { TeamPage } from './team-page';

/** Sub-screens for a phone which is signed in (the team edit), or which is not (sign in, team setup). */
const signedIn = (expected: boolean) => sessionGuard('team', expected, (event) => ['/team', event]);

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
