import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { ApiClient } from '../../core/api/api-client';
import { CommandId } from '../../core/api/command-id';
import { GameSummary, gameSummary, LibraryGame } from '../../core/api/library';
import { I18n, TranslationParams } from '../../core/i18n/i18n';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { newId } from '../../core/ids';
import { serverClock } from '../../core/live/server-clock';
import { BottomSheet } from '../../shared/bottom-sheet/bottom-sheet';
import { gameMode, minutes } from '../../shared/event-texts';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { SlideToConfirm } from '../../shared/slide-to-confirm/slide-to-confirm';
import {
  AgendaDraft,
  DraftItem,
  editAgenda,
  emptyAgendaDraft,
  storedAgendaDraft,
} from './agenda-draft';
import { RefereeContext } from '../referee-context';

/** The length of a break added with "+ Add break", in seconds. */
export const addedBreakSeconds = 600;
/** The step of the − / + buttons of an upcoming break, in seconds. */
export const breakStepSeconds = 300;
/** The longest break (`Guard.MaxBreak` on the server), in seconds. */
export const maxBreakSeconds = 4 * 3600;

/** A row of the agenda editor. */
interface AgendaRow {
  readonly entry: DraftItem;
  readonly time: string;
  readonly title: string;
  readonly sub: string;
  /** A played match which no longer counts in the results. */
  readonly excluded: boolean;
  /** Played: dimmed. */
  readonly past: boolean;
  /** The match or break going on now. */
  readonly now: boolean;
}

/** The open bottom sheet: a played match's options, or the games to add. */
type Sheet = { readonly kind: 'menu'; readonly id: string } | { readonly kind: 'games' };

/**
 * The referee's agenda editor: upcoming items are reordered (dragged by their handle, or with the arrow keys on it),
 * removed, and breaks made shorter or longer; matches and breaks are added; played matches are replayed, excluded
 * from the results or restored. Nothing changes for anyone else until the slide saves the draft, which the phone
 * keeps meanwhile (a reload loses nothing). The steps are worked out against the agenda as it is when saved, so the
 * event may go on while the referee edits.
 */
@Component({
  selector: 'app-referee-agenda',
  imports: [
    PhoneLayout,
    BottomSheet,
    NgTemplateOutlet,
    SlideToConfirm,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    TranslatePipe,
    NumberPipe,
  ],
  templateUrl: './referee-agenda.html',
  styleUrls: ['../referee-screen.css', './referee-agenda.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereeAgenda {
  protected readonly context = inject(RefereeContext);
  private readonly api = inject(ApiClient);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly now = serverClock();
  private readonly commandId = new CommandId();

  protected readonly view = this.context.referee;
  private readonly draft = storedAgendaDraft(this.context.event);
  private readonly edited = computed(() => editAgenda(this.view()!.agenda, this.draft.value()));
  protected readonly dirty = computed(() => this.edited().changes.length > 0);

  protected readonly sheet = signal<Sheet | null>(null);
  /** The active library games of "+ Add match" (loaded when the sheet opens), null while loading. */
  protected readonly games = signal<readonly GameSummary[] | null>(null);
  protected readonly gamesError = signal<string | null>(null);
  protected readonly breakStep = breakStepSeconds;
  protected readonly maxBreak = maxBreakSeconds;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** "Agenda saved": until the next change. */
  protected readonly saved = signal(false);
  /** A break of the draft started, so its new length was dropped: until the next change. */
  protected readonly lapsed = signal(false);

  /** The rows, timed from the start of the first upcoming item (the end of what runs now). */
  private readonly timed = computed(() => {
    const view = this.view()!;
    const next = view.agenda.find((item) => item.status === 'next');
    let cursor = Math.max(Date.parse(next?.start ?? view.estimatedEnd), this.now());
    const rows = this.edited().items.map((entry) => {
      if (entry.fixed) return this.row(entry, entry.item!.start);
      const start = cursor;
      cursor += entry.seconds * 1000;
      return this.row(entry, new Date(start));
    });
    return { rows, end: cursor };
  });
  protected readonly fixedRows = computed(() => this.timed().rows.filter((row) => row.entry.fixed));
  protected readonly upcomingRows = computed(() =>
    this.timed().rows.filter((row) => !row.entry.fixed),
  );
  protected readonly ends = computed(() => this.i18n.timeOfDay(new Date(this.timed().end)));

  /** The played match whose options are open. */
  protected readonly selected = computed(() => {
    const sheet = this.sheet();
    // Played matches stay on the agenda, so the row is there while its options are open
    return sheet?.kind === 'menu'
      ? this.timed().rows.find((row) => row.entry.id === sheet.id)!
      : null;
  });
  protected readonly canReplay = computed(
    () =>
      !this.edited().items.some(
        (entry) => !entry.item && entry.replayOf === this.selected()!.entry.id,
      ),
  );

  /** The event totals before and after the changes, shown when excluding or restoring changes them. */
  protected readonly totals = computed(() => {
    const view = this.view()!;
    const before = this.totalsOf((entry) => entry.item!.status === 'done');
    const after = this.totalsOf((entry) => entry.included);
    const changed = before.some((total, index) => total !== after[index]);
    return changed
      ? view.teams.map((team, index) => ({ team, before: before[index], after: after[index] }))
      : null;
  });

  constructor() {
    // A finished event's agenda cannot change any more
    effect(() => {
      const view = this.view();
      if (view && (view.finishedAt || view.archivedAt)) this.home();
    });
    // A new length of a break which started meanwhile no longer applies: it leaves the draft, and the screen says so
    effect(() => {
      const lapsed = this.view() ? this.edited().lapsed : [];
      if (!lapsed.length) return;
      untracked(() => {
        const draft = this.draft.value();
        const durations = { ...draft.durations };
        for (const id of lapsed) delete durations[id];
        this.draft.set({ ...draft, durations });
        this.lapsed.set(true);
      });
    });
  }

  // ----- Changes -----

  protected remove(entry: DraftItem): void {
    const draft = this.draft.value();
    this.change(
      entry.item
        ? { ...draft, removed: [...draft.removed, entry.id] }
        : { ...draft, added: draft.added.filter((item) => item.id !== entry.id) },
    );
  }

  /** − / + on an upcoming break: 5 minutes, between 5 minutes and 4 hours. */
  protected step(entry: DraftItem, direction: number): void {
    const seconds = Math.min(
      maxBreakSeconds,
      Math.max(breakStepSeconds, entry.seconds + direction * breakStepSeconds),
    );
    const draft = this.draft.value();
    this.change({ ...draft, durations: { ...draft.durations, [entry.id]: seconds } });
  }

  protected dropped(event: CdkDragDrop<unknown>): void {
    this.move(event.previousIndex, event.currentIndex);
  }

  /** The arrow keys on a handle move its item up or down. */
  protected key(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const to = index + step;
    if (step === 0 || to < 0 || to >= this.upcomingRows().length) return;
    event.preventDefault();
    this.move(index, to);
    // The focus stays on the moved item's handle (the rows are rendered again in the new order)
    const list = (event.currentTarget as HTMLElement).closest('.upcoming')!;
    setTimeout(() => list.querySelectorAll<HTMLElement>('.handle')[to].focus());
  }

  protected addBreak(): void {
    const draft = this.draft.value();
    this.change({
      ...draft,
      added: [...draft.added, { kind: 'break', id: newId(), seconds: addedBreakSeconds }],
    });
  }

  protected addMatch(game: GameSummary): void {
    const draft = this.draft.value();
    this.sheet.set(null);
    this.change({ ...draft, added: [...draft.added, { kind: 'match', id: newId(), game }] });
  }

  /** "Replay match": a copy goes right after what runs now (first of the upcoming items), the original stops counting. */
  protected replay(entry: DraftItem): void {
    const draft = this.draft.value();
    const id = newId();
    const included = { ...draft.included };
    delete included[entry.id];
    this.sheet.set(null);
    this.change({
      ...draft,
      order: draft.order && [id, ...draft.order],
      added: [...draft.added, { kind: 'replay', id, of: entry.id }],
      included,
    });
  }

  /** "Exclude from results" / "Restore to results". */
  protected toggleIncluded(entry: DraftItem): void {
    const draft = this.draft.value();
    this.sheet.set(null);
    this.change({ ...draft, included: { ...draft.included, [entry.id]: !entry.included } });
  }

  protected discard(): void {
    this.draft.set(emptyAgendaDraft);
    this.error.set(null);
    this.lapsed.set(false);
  }

  // ----- Sheets -----

  protected openMenu(entry: DraftItem): void {
    this.sheet.set({ kind: 'menu', id: entry.id });
  }

  /** "+ Add match": the active games of the library. */
  protected async openGames(): Promise<void> {
    this.sheet.set({ kind: 'games' });
    this.games.set(null);
    this.gamesError.set(null);
    try {
      const games = await this.api.get<LibraryGame[]>('/api/admin/games');
      this.games.set(games.filter((game) => game.isActive).map(gameSummary));
    } catch (error) {
      this.gamesError.set(this.i18n.error(error));
    }
  }

  protected closeSheet(): void {
    this.sheet.set(null);
  }

  protected gameSub(game: GameSummary): string {
    return gameMode(game, this.i18n);
  }

  protected gameLength(game: GameSummary): string {
    return minutes(game.matchSeconds, this.i18n);
  }

  // ----- Saving -----

  /**
   * The save slide completed. The draft stays editable while it is sent: changes made meanwhile are kept (the saved
   * ones drop out of the draft against the new agenda) and saved with the next slide.
   */
  protected async save(slider: SlideToConfirm): Promise<void> {
    const sent = this.draft.value();
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.context.send(this.commandId, 'POST', '/agenda', {
        changes: this.edited().changes,
      });
      if (this.draft.value() === sent) {
        this.draft.set(emptyAgendaDraft);
        this.saved.set(true);
      }
    } catch (error) {
      this.error.set(this.i18n.error(error));
    } finally {
      this.busy.set(false);
      // Without changes left the slider is gone (the pushed view already showed the saved agenda)
      if (this.dirty()) slider.reset();
    }
  }

  protected home(): void {
    void this.router.navigate(['/referee', this.context.event()]);
  }

  private change(draft: AgendaDraft): void {
    this.draft.set(draft);
    this.saved.set(false);
    this.lapsed.set(false);
  }

  private move(from: number, to: number): void {
    const order = this.upcomingRows().map((row) => row.entry.id);
    moveItemInArray(order, from, to);
    this.change({ ...this.draft.value(), order });
  }

  private totalsOf(counts: (entry: DraftItem) => boolean): number[] {
    const played = this.edited().items.filter(
      (entry) => entry.item?.result && !entry.item.result.isAbandoned,
    );
    return this.view()!.teams.map((team) =>
      played.filter(counts).reduce((sum, entry) => sum + entry.item!.result!.scores[team.id], 0),
    );
  }

  private row(entry: DraftItem, start: string | Date): AgendaRow {
    const item = entry.item;
    const status = item?.status;
    const length = minutes(entry.seconds, this.i18n);
    const title = entry.game
      ? this.t(entry.replayOf ? 'agendaEdit.replayTitle' : 'agenda.match', {
          number: entry.number,
          game: entry.game.name,
        })
      : this.t('control.breakTitle', { length });
    return {
      entry,
      time: this.i18n.timeOfDay(start),
      title,
      sub: this.sub(entry, length),
      excluded: !!item?.result && !item.result.isAbandoned && !entry.included,
      past: status === 'done' || status === 'abandoned' || status === 'excluded',
      now: status === 'running' || status === 'ended',
    };
  }

  /** The second line: the result, what runs now, or how the match is played. */
  private sub(entry: DraftItem, length: string): string {
    const item = entry.item;
    const result = item?.result;
    if (result) {
      if (result.isAbandoned) return this.t('control.status.abandoned');
      const score = this.view()!
        .teams.map((team) => this.i18n.number(result.scores[team.id]))
        .join(' : ');
      if (!entry.included) return this.t('agendaEdit.excluded', { score });
      if (result.isDraw) return this.t('agendaEdit.draw', { score });
      const winner = this.view()!.teams.find((team) => team.id === result.winners[0])!;
      return this.t('agendaEdit.won', { team: winner.name, score });
    }
    if (item?.status === 'ended') return this.t('control.status.notCertified');
    if (entry.kind === 'break') {
      if (item?.status === 'done') return this.t('control.status.done');
      return item?.status === 'running' ? this.t('agendaEdit.breakRunning') : '';
    }
    return this.t('agendaEdit.matchSub', { mode: gameMode(entry.game!, this.i18n), length });
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}
