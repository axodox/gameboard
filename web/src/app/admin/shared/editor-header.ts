import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';

/**
 * The header of the editors (game, event template, started event): the way back to the games and events, the
 * title, and while unlocked "Unsaved changes" (or "Saving…" while a save runs) with Discard, or "Saved", and Save.
 * Further buttons (Start event, Open scoreboard) are projected after Save.
 */
@Component({
  selector: 'app-editor-header',
  imports: [RouterLink, TranslatePipe],
  template: `
    <header class="page-header">
      <a class="btn back" routerLink="/admin" [attr.aria-label]="'editor.backToLibrary' | t">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"></path></svg>
        {{ back() }}
      </a>
      <div class="editor-titles">
        <h1 class="num">{{ title() }}</h1>
        @if (sub()) {
          <span class="sub" [class.green]="subGreen()">{{ sub() }}</span>
        }
      </div>
      <span class="spacer"></span>
      @if (editable()) {
        @if (dirty()) {
          <span class="dirty" role="status">{{
            (busy() ? 'editor.saving' : 'editor.unsaved') | t
          }}</span>
          <button type="button" class="btn" [disabled]="busy()" (click)="discard.emit()">
            {{ 'editor.discard' | t }}
          </button>
        } @else if (justSaved()) {
          <span class="saved" role="status">{{ savedText() || ('editor.saved' | t) }}</span>
        }
        <button
          type="button"
          class="btn"
          [class.btn-primary]="primarySave()"
          [disabled]="!dirty() || busy()"
          (click)="save.emit()"
        >
          {{ saveLabel() }}
        </button>
      }
      <ng-content />
    </header>
  `,
  styleUrls: ['./admin.css'],
  styles: `
    :host {
      flex: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditorHeader {
  /** The text of the way back: "Games", "Event templates", "Events". */
  readonly back = input.required<string>();
  readonly title = input.required<string>();
  readonly sub = input<string | null>(null);
  readonly subGreen = input(false);
  /** Unlocked, and there is something to edit: the save controls are shown. */
  readonly editable = input(false);
  readonly dirty = input(false);
  readonly justSaved = input(false);
  /** "Saved" by default. */
  readonly savedText = input<string | null>(null);
  readonly busy = input(false);
  readonly saveLabel = input.required<string>();
  /** Save is the main button (the game editor); next to Start event it is not. */
  readonly primarySave = input(true);
  readonly save = output<void>();
  readonly discard = output<void>();
}
