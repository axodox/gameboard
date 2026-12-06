import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { maxNameLength } from '../game/game-rules';

/**
 * The "Event" panel of the event editors: name, description, the start time (`HH:MM`) and the number of teams (two
 * in this version). A started event's panel shows when it started instead (as text: it cannot change any more), and its
 * teams and referee below (projected content).
 */
@Component({
  selector: 'app-event-details',
  imports: [TranslatePipe],
  template: `
    <h2 class="label">{{ 'agendaEditor.event' | t }}</h2>
    <label class="field">
      <span class="field-label">{{ 'gameEditor.name' | t }}</span>
      <input
        class="input"
        type="text"
        [maxLength]="maxName"
        [value]="name()"
        [disabled]="readonly()"
        (input)="nameChange.emit(text($event))"
      />
    </label>
    <label class="field">
      <span class="field-label">{{ 'gameEditor.description' | t }}</span>
      <textarea
        class="input"
        rows="3"
        [value]="description()"
        [disabled]="readonly()"
        (input)="descriptionChange.emit(text($event))"
      ></textarea>
    </label>
    <div class="pair">
      @if (timeLocked()) {
        <!-- History, in the 24 hour time of the page: a time field writes it the browser's way (05:30 PM) -->
        <div class="field">
          <span class="field-label">{{ timeLabel() | t }}</span>
          <span class="input num static started">{{ time() }}</span>
        </div>
      } @else {
        <label class="field">
          <span class="field-label">{{ timeLabel() | t }}</span>
          <input
            class="input num"
            type="time"
            [value]="time()"
            [disabled]="readonly()"
            (change)="changeTime($event)"
          />
        </label>
      }
      <div class="field">
        <span class="field-label">{{ 'agendaEditor.teams' | t }}</span>
        <span class="input num static">2</span>
      </div>
    </div>
    <p class="hint">{{ 'agendaEditor.teamsHint' | t }}</p>
    <ng-content />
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
      gap: 20px;
    }
    h2 {
      margin: 0;
    }
    textarea {
      resize: vertical;
    }
    /* Side by side where both fit; a narrow panel (phones) gives the start time the whole row, as the browser may
       write it with AM / PM next to its clock button */
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 14px;
    }
    .static {
      display: flex;
      align-items: center;
      color: var(--text-3);
    }
    .hint {
      margin: -8px 0 0;
    }
    @media (max-width: 1199px), (max-height: 599px) {
      :host {
        overflow-y: visible;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventDetails {
  readonly name = input.required<string>();
  readonly description = input.required<string>();
  /** The start time, `HH:MM`. */
  readonly time = input.required<string>();
  readonly timeLabel = input<TranslationKey>('agendaEditor.plannedStart');
  /** The event started: its start time is history. */
  readonly timeLocked = input(false);
  readonly readonly = input(false);
  readonly nameChange = output<string>();
  readonly descriptionChange = output<string>();
  /** A new start time, `HH:MM`. */
  readonly timeChange = output<string>();

  protected readonly maxName = maxNameLength;

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  /** A cleared time field keeps the time it had. */
  protected changeTime(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.value) this.timeChange.emit(input.value);
    else input.value = this.time();
  }
}
