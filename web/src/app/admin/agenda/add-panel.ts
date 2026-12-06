import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { GameDocument, gameSummary } from '../../core/api/library';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { minutes } from '../../shared/event-texts';
import { adminGameMode } from '../shared/admin-texts';
import { GameIcon } from '../shared/icons';

/** The lengths of the "Add a break" buttons, in minutes. */
export const addedBreakMinutes = [5, 10, 15] as const;

/**
 * "Add a match" and "Add a break" of the event editors: the active games of the library (each match gets its own
 * copy of the game) and breaks of 5, 10 or 15 minutes. Items are added at the end of the agenda.
 */
@Component({
  selector: 'app-add-panel',
  imports: [TranslatePipe, GameIcon],
  template: `
    <h2 class="label">{{ 'agendaEditor.addMatch' | t }}</h2>
    <p class="hint">{{ 'agendaEditor.addMatchHint' | t }}</p>
    @if (error(); as message) {
      <p class="banner error" role="alert">
        <span>{{ message }}</span>
        <button type="button" class="btn small" (click)="retry.emit()">
          {{ 'common.tryAgain' | t }}
        </button>
      </p>
    } @else if (!games()) {
      <p class="loading">{{ 'common.loading' | t }}</p>
    }
    @for (game of choices(); track game.document.id) {
      <div class="game">
        <app-game-icon [icon]="game.document.icon" [size]="40" />
        <span class="texts">
          <span class="name">{{ game.document.name }}</span>
          <span class="sub">{{ game.sub }}</span>
        </span>
        <button
          type="button"
          class="btn small"
          [attr.aria-label]="'agendaEditor.addNamed' | t: { name: game.document.name }"
          (click)="addMatch.emit(game.document)"
        >
          {{ 'agendaEditor.add' | t }}
        </button>
      </div>
    } @empty {
      @if (games()) {
        <p class="note">{{ 'agendaEditor.noGames' | t }}</p>
      }
    }
    <h2 class="label breaks-title">{{ 'agendaEditor.addBreak' | t }}</h2>
    <div class="breaks">
      @for (length of breakMinutes; track length) {
        <button
          type="button"
          class="btn"
          [attr.aria-label]="'agendaEditor.addBreakNamed' | t: { minutes: length }"
          (click)="addBreak.emit(length * 60)"
        >
          {{ 'agenda.minutes' | t: { count: length } }}
        </button>
      }
    </div>
  `,
  styleUrls: ['../shared/admin.css'],
  styles: `
    :host {
      min-height: 0;
      overflow-y: auto;
      padding: 24px;
      border-radius: 20px;
      background: var(--surface);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    h2 {
      margin: 0;
    }
    .hint {
      margin: -6px 0 0;
    }
    .game {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--bg);
    }
    .texts {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .name {
      font-size: 15px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .sub {
      font-size: 13px;
      color: var(--text-3);
    }
    .breaks-title {
      margin-top: 10px;
    }
    .breaks {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .breaks .btn {
      justify-content: center;
    }
    @media (max-width: 1199px), (max-height: 599px) {
      :host {
        overflow-y: visible;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddPanel {
  private readonly i18n = inject(I18n);

  /** The games of the library, null while loading. */
  readonly games = input.required<readonly GameDocument[] | null>();
  /** Why the games could not be loaded. */
  readonly error = input<string | null>(null);
  readonly addMatch = output<GameDocument>();
  /** A break of this many seconds. */
  readonly addBreak = output<number>();
  readonly retry = output<void>();

  protected readonly breakMinutes = addedBreakMinutes;
  /** The active games, with how each is played and its match length. */
  protected readonly choices = computed(() =>
    (this.games() ?? [])
      .filter((game) => game.isActive)
      .map((document) => {
        const summary = gameSummary(document);
        return {
          document,
          sub: `${adminGameMode(summary, this.i18n)} · ${minutes(summary.matchSeconds, this.i18n)}`,
        };
      }),
  );
}
