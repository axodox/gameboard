import { CanMatchFn, Routes } from '@angular/router';
import { isId } from './core/ids';
import { NotFound } from './not-found/not-found';

/** Event screens only match an event id; anything else is not found (the server knows events by GUID only). */
export const eventIdMatches: CanMatchFn = (_route, segments) => isId(segments[1]?.path);

/**
 * The screens. The server loads the app for these addresses (`WebApp.Routes`), so keep the two lists in step.
 * Screens load on demand: a phone does not download the big screen.
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'admin' },
  {
    path: 'admin',
    title: 'Gameboard',
    loadComponent: () => import('./admin/admin-page').then((m) => m.AdminPage),
  },
  {
    path: 'screen/:event',
    title: 'Gameboard',
    canMatch: [eventIdMatches],
    loadComponent: () => import('./screen/screen-page').then((m) => m.ScreenPage),
  },
  {
    path: 'team/:event',
    title: 'Gameboard',
    canMatch: [eventIdMatches],
    data: { role: 'team' },
    loadComponent: () => import('./controller/controller-page').then((m) => m.ControllerPage),
  },
  {
    path: 'referee/:event',
    title: 'Gameboard',
    canMatch: [eventIdMatches],
    data: { role: 'referee' },
    loadComponent: () => import('./controller/controller-page').then((m) => m.ControllerPage),
  },
  {
    path: 'kit',
    title: 'Gameboard',
    loadComponent: () => import('./kit/kit-page').then((m) => m.KitPage),
  },
  { path: '**', title: 'Gameboard', component: NotFound },
];
