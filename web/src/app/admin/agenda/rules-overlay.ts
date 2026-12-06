import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { GameDocument } from '../../core/api/library';
import { TranslatePipe } from '../../core/i18n/pipes';
import { GameEditor } from '../game/game-editor';
import { AdminDialog } from '../shared/admin-dialog';

/**
 * "Edit rules" of a match in the event editors: the game editor on the match's own copy of the game, over the
 * page. Changes go into the page's draft at once (saved with the page's Save); the library game stays as it is.
 */
@Component({
  selector: 'app-rules-overlay',
  imports: [TranslatePipe, AdminDialog, GameEditor],
  template: `
    <app-admin-dialog [title]="title()" [fill]="true" (closed)="closed.emit()">
      <p class="hint">{{ 'agendaEditor.rulesHint' | t }}</p>
      <app-game-editor
        class="editor"
        [game]="game()"
        [savedRules]="savedRules()"
        (gameChange)="gameChange.emit($event)"
      />
      <button actions type="button" class="btn btn-primary" (click)="closed.emit()">
        {{ 'agendaEdit.done' | t }}
      </button>
    </app-admin-dialog>
  `,
  styleUrls: ['../shared/admin.css'],
  styles: `
    .hint {
      margin: -8px 0 0;
    }
    /* The editor's columns scroll on their own in the window-sized dialog (stacked ones scroll with it) */
    .editor {
      flex: 1;
      min-height: 0;
    }
    @media (max-width: 1199px), (max-height: 599px) {
      .editor {
        flex: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RulesOverlay {
  /** "Rules of Match 2 · Platformer race". */
  readonly title = input.required<string>();
  /** The match's copy of the game, as the draft has it. */
  readonly game = input.required<GameDocument>();
  /** The rules of the saved copy, which can only be switched off. */
  readonly savedRules = input.required<ReadonlySet<string>>();
  readonly gameChange = output<GameDocument>();
  readonly closed = output<void>();
}
