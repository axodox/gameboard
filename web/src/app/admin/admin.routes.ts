import { Routes } from '@angular/router';
import { EventPage } from './event/event-page';
import { GamePage } from './game/game-page';
import { AdminLibrary } from './library/admin-library';
import { unsavedChangesGuard } from './shared/unsaved-changes';
import { TemplatePage } from './template/template-page';

/** The desktop pages under `/admin`: the games and events page and the editors. */
export const adminRoutes: Routes = [
  { path: '', component: AdminLibrary },
  { path: 'games/:game', component: GamePage, canDeactivate: [unsavedChangesGuard] },
  {
    path: 'templates/:template',
    component: TemplatePage,
    canDeactivate: [unsavedChangesGuard],
  },
  { path: 'events/:event', component: EventPage, canDeactivate: [unsavedChangesGuard] },
];
