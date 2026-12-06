import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';

/**
 * Says that the game or template was saved in another window meanwhile (the save was refused, the draft is kept),
 * with the two ways on: load the saved version (the draft is lost) or save the draft over it.
 */
@Component({
  selector: 'app-conflict-banner',
  imports: [TranslatePipe],
  template: `
    <p class="banner error" role="alert">
      <span>{{ message() }}</span>
      <button type="button" class="btn small" [disabled]="busy()" (click)="reload.emit()">
        {{ 'editor.loadSaved' | t }}
      </button>
      <button
        type="button"
        class="btn small btn-danger"
        [disabled]="busy()"
        (click)="overwrite.emit()"
      >
        {{ 'editor.overwrite' | t }}
      </button>
    </p>
  `,
  styleUrls: ['./admin.css'],
  styles: `
    :host {
      display: contents;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConflictBanner {
  readonly message = input.required<string>();
  readonly busy = input(false);
  readonly reload = output<void>();
  readonly overwrite = output<void>();
}
