import { moveItemInArray } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import { CommandId } from '../../core/api/command-id';
import { GameDocument, gameSummary, timeSpan } from '../../core/api/library';
import { EventView, TeamView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { newId } from '../../core/ids';
import { LiveConnection } from '../../core/live/live-connection';
import { serverClock } from '../../core/live/server-clock';
import { AgendaDraft, DraftItem, editAgenda, emptyAgendaDraft } from '../../shared/agenda-draft';
import { ConnectionOverlay } from '../../shared/connection-overlay/connection-overlay';
import { draftItemSub, draftItemTitle } from '../../shared/event-texts';
import { AdminSession } from '../admin-session';
import { adminGameMode } from '../shared/admin-texts';
import { AddPanel } from '../agenda/add-panel';
import { AgendaList, AgendaRow } from '../agenda/agenda-list';
import { agendaSummary, RulesQuery } from '../agenda/agenda-texts';
import { EventDetails } from '../agenda/event-details';
import { RulesOverlay } from '../agenda/rules-overlay';
import { gameProblem } from '../game/game-rules';
import { AdminDialog } from '../shared/admin-dialog';
import { EditorHeader } from '../shared/editor-header';
import { EditorLock } from '../shared/editor-lock';
import { UnlockDialog } from '../shared/unlock-dialog';
import { LeaveDialog, LeavesSafely, UnsavedChanges } from '../shared/unsaved-changes';

/** How long the page waits for the live view to show what it saved before it forgets the saved draft anyway. */
export const shownTimeoutMs = 3000;

/** The name, description and start time (`HH:MM`) of the "Event" panel. */
interface Details {
  readonly name: string;
  readonly description: string;
  readonly time: string;
}

/** Whose PIN the open dialog resets. */
type PinReset = { readonly kind: 'team'; readonly team: TeamView } | { readonly kind: 'referee' };

/** A save whose answer came, until the live view shows it. */
interface Pending {
  readonly version: number;
  readonly draft: AgendaDraft;
  readonly details: Partial<Details>;
}

/** The details the user changed, none while unchanged. */
const unchanged: Partial<Details> = {};

/** `HH:MM` of a time, in the local time of this computer (the server plans with its own, the same one). */
function localTime(time: string): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * A started event's page (`/admin/events/:event`): its details, the PINs of the teams and the referee (reset for a
 * forgotten one), and its agenda, live. Played and running items are locked; upcoming ones are reordered, resized
 * and removed, their rules edited ("Edit rules" on the match's own copy of the game), and matches and breaks added.
 * The changes are a draft until Save, worked out against the agenda as it is then (`editAgenda`): the event may go
 * on meanwhile. A finished or archived event is only shown.
 */
@Component({
  selector: 'app-event-page',
  imports: [
    RouterLink,
    TranslatePipe,
    EditorHeader,
    EditorLock,
    EventDetails,
    AgendaList,
    AddPanel,
    RulesOverlay,
    AdminDialog,
    UnlockDialog,
    LeaveDialog,
    ConnectionOverlay,
  ],
  providers: [LiveConnection],
  templateUrl: './event-page.html',
  styleUrls: [
    '../shared/admin-page.css',
    '../shared/admin.css',
    '../agenda/event-editor.css',
    './event-page.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventPage implements LeavesSafely {
  protected readonly session = inject(AdminSession);
  private readonly i18n = inject(I18n);
  protected readonly live = inject(LiveConnection);
  private readonly now = serverClock();
  private readonly rulesQuery = new RulesQuery();
  private readonly detailsCommand = new CommandId();
  private readonly agendaCommand = new CommandId();

  /** The id of the event (route parameter). */
  readonly event = input.required<string>();
  /** The match whose rules are open (query parameter). */
  readonly rules = input<string>();

  protected readonly view = this.live.view;
  private readonly draft = signal<AgendaDraft>(emptyAgendaDraft);
  /**
   * The details the user changed, over the live ones: a field left alone follows what another window saves, and
   * only the changed ones are sent.
   */
  private readonly details = signal<Partial<Details>>(unchanged);
  private readonly pending = signal<Pending | null>(null);
  protected readonly games = signal<readonly GameDocument[] | null>(null);
  protected readonly gamesError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly justSaved = signal(false);
  /** Changes of items which started meanwhile were dropped: until the next change. */
  protected readonly lapsed = signal(false);
  protected readonly reset = signal<PinReset | null>(null);
  protected readonly resetBusy = signal(false);
  protected readonly resetError = signal<string | null>(null);
  protected readonly unlocking = signal(false);

  private readonly edited = computed(() => editAgenda(this.view()!.agenda, this.draft()));
  /** A match started: the planned start is history, and played and running items are locked. */
  protected readonly started = computed(() =>
    this.view()!.agenda.some((item) => item.status !== 'next' && item.status !== 'upcoming'),
  );
  /** Finished or archived: only shown. */
  protected readonly readonly = computed(() => {
    const view = this.view()!;
    return !!(view.finishedAt || view.archivedAt);
  });
  private readonly savedDetails = computed<Details>(() => {
    const view = this.view()!;
    return {
      name: view.name,
      description: view.description,
      time: localTime(this.started() ? view.agenda[0].start : view.plannedStart),
    };
  });
  /** The changed details which differ from the live ones (the start time only before the first match): what Save sends. */
  private readonly changedDetails = computed<Partial<Details>>(() => {
    const saved = this.savedDetails();
    const started = this.started();
    return Object.fromEntries(
      Object.entries(this.details()).filter(
        ([key, value]) => value !== saved[key as keyof Details] && !(key === 'time' && started),
      ),
    );
  });
  protected readonly shownDetails = computed(() => ({
    ...this.savedDetails(),
    ...this.changedDetails(),
  }));
  private readonly detailsChanged = computed(() => Object.keys(this.changedDetails()).length > 0);
  protected readonly dirty = computed(
    () => !!this.view() && (this.detailsChanged() || this.edited().changes.length > 0),
  );
  protected readonly unsaved = new UnsavedChanges(this.dirty);

  protected readonly sub = computed(() => {
    const view = this.view();
    if (!view) return null;
    if (view.archivedAt) return this.i18n.t('eventEditor.sub.archived');
    if (view.finishedAt) return this.i18n.t('eventEditor.sub.finished');
    const at = this.started() ? view.agenda[0].start : view.plannedStart;
    const params = { date: this.i18n.date(at), time: this.i18n.timeOfDay(at) };
    return this.started()
      ? this.i18n.t('eventEditor.sub.running', params)
      : this.i18n.t('eventEditor.sub.planned', params);
  });

  /** The minute of the server's clock: the estimated times of the upcoming items move with it. */
  private readonly minute = computed(() => Math.floor(this.now() / 60_000));
  /**
   * The rows with their times, and the span of the agenda as the big screen has it: from the first item's (actual
   * or estimated) start to the estimated end, or to the finish of a finished event.
   */
  private readonly timed = computed(() => {
    const view = this.view()!;
    const next = view.agenda.find((item) => item.status === 'next');
    let cursor = Math.max(Date.parse(next?.start ?? view.estimatedEnd), this.minute() * 60_000);
    let start = cursor;
    const rows = this.edited().items.map((entry, index) => {
      const at = entry.fixed ? Date.parse(entry.item!.start) : cursor;
      if (!entry.fixed) cursor += entry.seconds * 1000;
      if (index === 0) start = at;
      return this.row(entry, new Date(at));
    });
    return { rows, start, end: view.finishedAt ? Date.parse(view.finishedAt) : cursor };
  });
  protected readonly rows = computed(() => this.timed().rows);
  protected readonly summary = computed(() => {
    const { rows, start, end } = this.timed();
    return agendaSummary(
      rows,
      this.i18n.timeOfDay(new Date(start)),
      this.i18n.timeOfDay(new Date(end)),
      this.i18n,
    );
  });

  /** The teams and the referee, with whether their PIN is set. */
  protected readonly access = computed(() => {
    const view = this.view()!;
    return [
      ...view.teams.map((team) => ({
        id: team.id,
        name: team.name,
        color: team.color,
        isSet: team.isPinSet,
        note: team.isPinSet
          ? this.i18n.t('eventEditor.pin.team', {
              count: team.members.filter((member) => member.isActive).length,
            })
          : this.i18n.t('eventEditor.pin.reset'),
        reset: { kind: 'team', team } as PinReset,
      })),
      {
        id: 'referee',
        name: this.i18n.t('eventEditor.referee'),
        color: 'var(--text)',
        isSet: view.isRefereePinSet,
        note: this.i18n.t(
          view.isRefereePinSet ? 'eventEditor.pin.referee' : 'eventEditor.pin.none',
        ),
        reset: { kind: 'referee' } as PinReset,
      },
    ];
  });
  protected readonly resetName = computed(() => {
    const reset = this.reset()!;
    return reset.kind === 'team' ? reset.team.name : this.i18n.t('eventEditor.referee');
  });

  /** The upcoming match whose "Edit rules" is open. */
  protected readonly rulesItem = computed(() => {
    const id = this.rules();
    const entry = this.view() && this.edited().items.find((item) => item.id === id);
    if (!entry || entry.fixed || entry.kind !== 'match') return null;
    const source = entry.item?.source ?? null;
    return {
      id: entry.id,
      title: this.i18n.t('agendaEditor.rulesTitle', { item: draftItemTitle(entry, this.i18n) }),
      game: this.gameOf(entry.id),
      savedRules: new Set(source?.rules.map((rule) => rule.id) ?? []),
    };
  });

  constructor() {
    // The admin view of the event, live: only with the admin session (a locked page shows the lock)
    effect(() => {
      const event = this.event();
      const token = this.session.token();
      untracked(() => {
        if (token) this.live.start(event, 'admin', token);
        else this.live.stop();
      });
    });
    // What was saved shows in the live view: the draft starts over (unless it changed meanwhile)
    effect(() => {
      const pending = this.pending();
      const version = this.view()?.version ?? -1;
      if (pending && version >= pending.version) untracked(() => this.settle(pending));
    });
    // Changes of items which started meanwhile no longer apply: they leave the draft, and the page says so
    effect(() => {
      const lapsed = this.view() ? this.edited().lapsed : [];
      if (!lapsed.length) return;
      untracked(() => {
        const draft = this.draft();
        const durations = { ...draft.durations };
        const games = { ...draft.games };
        for (const id of lapsed) {
          delete durations[id];
          delete games[id];
        }
        this.draft.set({ ...draft, durations, games });
        this.lapsed.set(true);
      });
    });
    void this.loadGames();
  }

  canLeave(): boolean | Promise<boolean> {
    return this.unsaved.canLeave();
  }

  // ----- Details -----

  protected setName(name: string): void {
    this.changeDetails({ name });
  }

  protected setDescription(description: string): void {
    this.changeDetails({ description });
  }

  protected setTime(time: string): void {
    this.changeDetails({ time });
  }

  // ----- Agenda -----

  protected move(change: { from: number; to: number }): void {
    const order = this.rows()
      .filter((row) => !row.fixed)
      .map((row) => row.id);
    moveItemInArray(order, change.from, change.to);
    this.change({ ...this.draft(), order });
  }

  protected remove(id: string): void {
    const draft = this.draft();
    const games = { ...draft.games };
    delete games[id];
    const onAgenda = this.view()!.agenda.some((item) => item.id === id);
    this.change(
      onAgenda
        ? { ...draft, removed: [...draft.removed, id], games }
        : { ...draft, added: draft.added.filter((item) => item.id !== id), games },
    );
  }

  /** A match's length is its game copy's; a break's is its own. */
  protected resize(change: { id: string; seconds: number }): void {
    const draft = this.draft();
    const entry = this.edited().items.find((item) => item.id === change.id)!;
    if (entry.kind === 'match') {
      this.changeGame(change.id, {
        ...this.gameOf(change.id),
        matchLength: timeSpan(change.seconds),
      });
      return;
    }
    this.change({ ...draft, durations: { ...draft.durations, [change.id]: change.seconds } });
  }

  /** A match of a library game: its copy is kept in the draft, so its rules can be edited before saving. */
  protected addMatch(game: GameDocument): void {
    const draft = this.draft();
    const id = newId();
    this.change({
      ...draft,
      added: [...draft.added, { kind: 'match', id, game: gameSummary(game) }],
      games: { ...draft.games, [id]: structuredClone(game) },
    });
  }

  protected addBreak(seconds: number): void {
    const draft = this.draft();
    this.change({ ...draft, added: [...draft.added, { kind: 'break', id: newId(), seconds }] });
  }

  protected openRules(id: string): void {
    this.rulesQuery.open(id);
  }

  protected closeRules(): void {
    this.rulesQuery.close();
  }

  protected changeGame(id: string, game: GameDocument): void {
    const draft = this.draft();
    this.change({ ...draft, games: { ...draft.games, [id]: game } });
  }

  // ----- Saving -----

  protected discard(): void {
    this.draft.set(emptyAgendaDraft);
    this.details.set(unchanged);
    this.error.set(null);
    this.lapsed.set(false);
  }

  /**
   * Save: the details, then the agenda. The page stays editable while they are sent; once the live view shows them,
   * the saved draft starts over (changes made meanwhile are kept, and saved with the next Save).
   */
  protected async save(): Promise<void> {
    const problem = this.problem();
    if (problem) {
      this.error.set(problem);
      return;
    }
    const sentDraft = this.draft();
    const sentDetails = this.details();
    const url = `/api/admin/events/${this.event()}`;
    this.busy.set(true);
    this.error.set(null);
    let version: number | null = null;
    try {
      if (this.detailsChanged()) {
        const body = this.detailsBody();
        version = await this.session.command(
          'PUT',
          `${url}/details`,
          body,
          this.detailsCommand.for(body),
        );
      }
      const changes = this.edited().changes;
      if (changes.length) {
        const body = { changes };
        version = await this.session.command(
          'POST',
          `${url}/agenda`,
          body,
          this.agendaCommand.for(body),
        );
      }
      this.justSaved.set(true);
      // An answer without the revision: the view the page has shows it as far as it can tell
      this.wait({ version: version ?? 0, draft: sentDraft, details: sentDetails });
      this.newCommands();
    } catch (error) {
      // Only a save which got no answer is sent again as the same command (it may have run)
      if (error instanceof ApiError && !error.isOffline) this.newCommands();
      this.error.set(this.i18n.error(error));
    } finally {
      this.busy.set(false);
    }
  }

  // ----- PINs -----

  protected askReset(reset: PinReset): void {
    this.resetError.set(null);
    this.reset.set(reset);
  }

  protected closeReset(): void {
    this.reset.set(null);
  }

  /** Resets a PIN: the phone is signed out, and the next phone which opens the link sets a new one. */
  protected async confirmReset(): Promise<void> {
    // The second click of a double click comes before the button is disabled
    if (this.resetBusy()) return;
    const reset = this.reset()!;
    const path = reset.kind === 'team' ? `teams/${reset.team.id}/pin` : 'referee/pin';
    this.resetBusy.set(true);
    this.resetError.set(null);
    try {
      await this.session.run('DELETE', `/api/admin/events/${this.event()}/${path}`);
      this.reset.set(null);
    } catch (error) {
      this.resetError.set(this.i18n.error(error));
    } finally {
      this.resetBusy.set(false);
    }
  }

  // ----- Session -----

  /** The session ended (the admin PIN was reset): unlock again. */
  protected signInAgain(): void {
    this.unlocking.set(true);
  }

  protected unlocked(): void {
    this.unlocking.set(false);
  }

  protected closeUnlock(): void {
    this.unlocking.set(false);
  }

  protected loadGames(): Promise<void> {
    this.gamesError.set(null);
    return this.session
      .read<GameDocument[]>('/api/admin/games')
      .then((games) => this.games.set(games))
      .catch((error: unknown) => this.gamesError.set(this.i18n.error(error)));
  }

  // ----- Helpers -----

  /** The game of an upcoming match as the draft has it: the edited copy, or the match's own. */
  private gameOf(id: string): GameDocument {
    return this.draft().games?.[id] ?? this.view()!.agenda.find((item) => item.id === id)!.source!;
  }

  private change(draft: AgendaDraft): void {
    this.draft.set(draft);
    this.touched();
  }

  private changeDetails(change: Partial<Details>): void {
    this.details.set({ ...this.details(), ...change });
    this.touched();
  }

  /**
   * The next save is a new command, even with the same body: the server answers a request id it knows with its first
   * answer without running it again (the same change saved again after another window undid it must run).
   */
  private newCommands(): void {
    this.detailsCommand.reset();
    this.agendaCommand.reset();
  }

  private touched(): void {
    this.justSaved.set(false);
    this.lapsed.set(false);
    this.error.set(null);
  }

  /** What the server would refuse, as the page says it. */
  private problem(): string | null {
    const details = this.shownDetails();
    if (!details.name.trim()) return this.i18n.t('errors.event.nameRequired');
    for (const [id, game] of Object.entries(this.draft().games ?? {})) {
      const problem = gameProblem(game);
      if (problem && this.edited().items.some((item) => item.id === id && !item.fixed)) {
        this.openRules(id);
        return this.i18n.t(problem.key);
      }
    }
    return null;
  }

  /** The changed details only: the others stay as they are on the server (another window may have changed them). */
  private detailsBody(): { name?: string; description?: string; plannedStart?: string } {
    const { name, description, time } = this.changedDetails();
    const body: { name?: string; description?: string; plannedStart?: string } = {};
    if (name !== undefined) body.name = name.trim();
    if (description !== undefined) body.description = description.trim();
    if (time !== undefined) {
      // The planned day stays; only the time of day changes
      const planned = new Date(this.view()!.plannedStart);
      const [hours, minutes] = time.split(':').map(Number);
      planned.setHours(hours, minutes, 0, 0);
      body.plannedStart = planned.toISOString();
    }
    return body;
  }

  /** Forgets the saved draft once the live view shows it, or after `shownTimeoutMs` if the view is late. */
  private wait(pending: Pending): void {
    this.pending.set(pending);
    setTimeout(() => {
      if (this.pending() === pending) this.settle(pending);
    }, shownTimeoutMs);
  }

  private settle(pending: Pending): void {
    this.pending.set(null);
    if (this.draft() === pending.draft) this.draft.set(emptyAgendaDraft);
    if (this.details() === pending.details) this.details.set(unchanged);
  }

  private row(entry: DraftItem, start: string | Date): AgendaRow {
    const status = entry.item?.status;
    const view: EventView = this.view()!;
    return {
      id: entry.id,
      kind: entry.kind,
      time: this.i18n.timeOfDay(start),
      title: draftItemTitle(entry, this.i18n),
      sub: draftItemSub(entry, view.teams, this.i18n, adminGameMode),
      seconds: entry.seconds,
      fixed: entry.fixed,
      now: status === 'running' || status === 'ended',
    };
  }
}
