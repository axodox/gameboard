import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AgendaKind } from '../../core/api/models';
import { TranslatePipe } from '../../core/i18n/pipes';
import { breakStepSeconds, maxBreakSeconds } from '../../shared/agenda-draft';
import { limits } from '../game/game-rules';
import { Stepper } from '../shared/stepper';

/** A row of the agenda of the event editors. */
export interface AgendaRow {
  readonly id: string;
  readonly kind: AgendaKind;
  /** The (estimated) time of day it starts. */
  readonly time: string;
  readonly title: string;
  readonly sub: string;
  /** The match length or the break's, in seconds. */
  readonly seconds: number;
  /** Played, running, or waiting for certification: it stays where it is, as it is. */
  readonly fixed: boolean;
  /** The match or break going on now. */
  readonly now: boolean;
}

/** The lengths of an upcoming item, in minutes: matches as in the game editor, breaks as on the referee's phone. */
export function lengthLimits(kind: AgendaKind): { min: number; max: number; step: number } {
  return kind === 'match'
    ? limits.matchMinutes
    : { min: breakStepSeconds / 60, max: maxBreakSeconds / 60, step: breakStepSeconds / 60 };
}

/**
 * The agenda of the template editor and of a started event's page: the fixed items (played and running ones), then
 * the upcoming ones, which are reordered (dragged by their handle, or with the arrow keys on it), made shorter or
 * longer, removed, and whose matches' rules are edited. The page owns the agenda: the list only says what changed.
 */
@Component({
  selector: 'app-agenda-list',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, NgTemplateOutlet, TranslatePipe, Stepper],
  template: `
    @for (row of fixedRows(); track row.id) {
      <div class="row fixed" [class.now]="row.now" [class.match]="row.kind === 'match'">
        <span class="grip" aria-hidden="true"></span>
        <ng-container *ngTemplateOutlet="texts; context: { $implicit: row }" />
        @if (row.now) {
          <span class="chip now">{{ 'agendaEdit.now' | t }}</span>
        }
      </div>
    }
    <div
      class="upcoming"
      cdkDropList
      cdkDropListLockAxis="y"
      [cdkDropListDisabled]="readonly()"
      (cdkDropListDropped)="dropped($event)"
    >
      @for (row of upcomingRows(); track row.id; let index = $index) {
        <div class="row" cdkDrag [class.match]="row.kind === 'match'">
          @if (readonly()) {
            <span class="grip" aria-hidden="true"></span>
          } @else {
            <button
              type="button"
              class="grip handle"
              cdkDragHandle
              [attr.aria-label]="'agendaEdit.drag' | t: { item: row.title }"
              (keydown)="key($event, index)"
            >
              <svg aria-hidden="true" viewBox="0 0 12 20">
                <circle cx="3" cy="4" r="1.6"></circle>
                <circle cx="9" cy="4" r="1.6"></circle>
                <circle cx="3" cy="10" r="1.6"></circle>
                <circle cx="9" cy="10" r="1.6"></circle>
                <circle cx="3" cy="16" r="1.6"></circle>
                <circle cx="9" cy="16" r="1.6"></circle>
              </svg>
            </button>
          }
          <ng-container *ngTemplateOutlet="texts; context: { $implicit: row }" />
          @if (!readonly()) {
            <span class="controls">
              @if (row.kind === 'match') {
                <button type="button" class="btn small" (click)="editRules.emit(row.id)">
                  {{ 'agendaEditor.editRules' | t }}
                </button>
              }
              <app-stepper
                [value]="row.seconds / 60"
                [min]="lengths[row.kind].min"
                [max]="lengths[row.kind].max"
                [step]="lengths[row.kind].step"
                [unit]="'gameEditor.min' | t"
                [label]="'agendaEditor.length' | t: { item: row.title }"
                [lessLabel]="
                  (row.kind === 'match' ? 'gameEditor.shorterMatch' : 'agendaEdit.shorter') | t
                "
                [moreLabel]="
                  (row.kind === 'match' ? 'gameEditor.longerMatch' : 'agendaEdit.longer') | t
                "
                (valueChange)="resized.emit({ id: row.id, seconds: $event * 60 })"
              />
            </span>
            <button
              type="button"
              class="remove"
              [attr.aria-label]="'agendaEdit.remove' | t: { item: row.title }"
              (click)="removed.emit(row.id)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M6 6l12 12M18 6L6 18"></path>
              </svg>
            </button>
          }
        </div>
      }
    </div>

    <ng-template #texts let-row>
      <span class="num time">{{ row.time }}</span>
      <span class="texts">
        <span class="title">{{ row.title }}</span>
        @if (row.sub) {
          <span class="sub">{{ row.sub }}</span>
        }
      </span>
    </ng-template>
  `,
  styleUrls: ['../shared/admin.css', './agenda-list.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgendaList {
  /** The fixed rows first, then the upcoming ones. */
  readonly rows = input.required<readonly AgendaRow[]>();
  /** A finished event, or editing is locked: the agenda is only shown. */
  readonly readonly = input(false);
  /** An upcoming item moved from one place to another (indices among the upcoming items). */
  readonly moved = output<{ from: number; to: number }>();
  readonly removed = output<string>();
  readonly resized = output<{ id: string; seconds: number }>();
  /** "Edit rules" of an upcoming match. */
  readonly editRules = output<string>();

  protected readonly fixedRows = computed(() => this.rows().filter((row) => row.fixed));
  protected readonly upcomingRows = computed(() => this.rows().filter((row) => !row.fixed));
  protected readonly lengths = { match: lengthLimits('match'), break: lengthLimits('break') };

  protected dropped(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex !== event.currentIndex)
      this.moved.emit({ from: event.previousIndex, to: event.currentIndex });
  }

  /** The arrow keys on a handle move its item up or down; the focus stays on the moved item's handle. */
  protected key(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const to = index + step;
    if (step === 0 || to < 0 || to >= this.upcomingRows().length) return;
    event.preventDefault();
    this.moved.emit({ from: index, to });
    const list = (event.currentTarget as HTMLElement).closest('.upcoming')!;
    setTimeout(() => list.querySelectorAll<HTMLElement>('.handle')[to].focus());
  }
}
