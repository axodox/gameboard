import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmSheet } from './shared/confirm-sheet/confirm-sheet';

/** The app shell: the screen of the route, and the confirmation sheet shared by the phone screens. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmSheet],
  template: `
    <router-outlet />
    <app-confirm-sheet />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
