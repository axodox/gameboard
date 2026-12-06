import { Routes } from '@angular/router';
import { sessionGuard } from '../core/session/session-guard';
import { RefereeAgenda } from './agenda/referee-agenda';
import { RefereeCertify } from './certify/referee-certify';
import { RefereeHome } from './referee-home';
import { RefereePage } from './referee-page';
import { RefereeSignIn } from './sign-in/referee-sign-in';

/** The referee's screens need its session; the sign in is for a phone without one. */
const signedIn = sessionGuard('referee', true, (event) => ['/referee', event, 'sign-in']);
const signedOut = sessionGuard('referee', false, (event) => ['/referee', event]);

/** The screens of the referee controller, under `/referee/:event`. */
export const refereeRoutes: Routes = [
  {
    path: '',
    component: RefereePage,
    children: [
      { path: '', component: RefereeHome, canActivate: [signedIn] },
      { path: 'sign-in', component: RefereeSignIn, canActivate: [signedOut] },
      { path: 'certify', component: RefereeCertify, canActivate: [signedIn] },
      { path: 'agenda', component: RefereeAgenda, canActivate: [signedIn] },
      { path: '**', redirectTo: '' },
    ],
  },
];
