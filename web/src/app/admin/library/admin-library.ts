import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiClient } from '../../core/api/api-client';
import { GameDocument, TemplateDocument } from '../../core/api/library';
import { EventSummary } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { AdminSession } from '../admin-session';
import { AdminDialog } from '../shared/admin-dialog';
import { gameTags, templateItemSeconds, templateSummary } from '../shared/admin-texts';
import { GameIcon } from '../shared/icons';
import { StartDialog, StartedBanner, StartedEvent } from '../shared/start-dialog';
import { UnlockDialog } from '../shared/unlock-dialog';
import { LanguageToggle } from '../../shared/language-toggle/language-toggle';
import { eventCard } from './event-card';

/** How often the page reads the library and the events again, in ms (the events go on meanwhile). */
export const refreshMs = 10_000;

/** The columns of the page, each with its "Show removed" link. */
type Column = 'games' | 'templates' | 'events';

/** What the page reads from the server. */
interface Library {
  readonly games: readonly GameDocument[];
  readonly templates: readonly TemplateDocument[];
  readonly events: readonly EventSummary[];
}

/** The open dialog. */
type Dialog =
  | { readonly kind: 'unlock'; readonly first: boolean }
  | { readonly kind: 'start'; readonly template: TemplateDocument }
  | { readonly kind: 'archive'; readonly event: EventSummary };

/**
 * The games and events page (`/admin`): three columns with the games of the library, the event templates and the
 * events. It is read only until editing is unlocked with the admin PIN (the first visit sets it); then games and
 * templates are added, edited, removed and restored, templates started, and events managed, removed, restored and
 * archived. Removing is reversible, so it needs no confirmation; starting and archiving ask first.
 */
@Component({
  selector: 'app-admin-library',
  imports: [
    RouterLink,
    TranslatePipe,
    NumberPipe,
    AdminDialog,
    UnlockDialog,
    StartDialog,
    StartedBanner,
    GameIcon,
    LanguageToggle,
  ],
  templateUrl: './admin-library.html',
  styleUrls: ['../shared/admin-page.css', '../shared/admin.css', './admin-library.css'],
  host: { '(window:focus)': 'refresh()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLibrary {
  protected readonly session = inject(AdminSession);
  private readonly api = inject(ApiClient);
  private readonly i18n = inject(I18n);

  /** What the page shows, once read. */
  private readonly library = signal<Library | null>(null);
  /** The number of the last read started, and of the one the page shows. */
  private reads = 0;
  private shownRead = 0;
  protected readonly loaded = computed(() => this.library() !== null);
  /** Why the page could not be loaded (the first time; later refreshes keep what it shows). */
  protected readonly loadError = signal<string | null>(null);
  /** Why an action failed, until the next one. */
  protected readonly notice = signal<string | null>(null);
  /** The id of the item whose action runs. */
  protected readonly busy = signal<string | null>(null);
  protected readonly dialog = signal<Dialog | null>(null);
  protected readonly unlockDialog = computed(() => this.open('unlock'));
  protected readonly startDialog = computed(() => this.open('start'));
  protected readonly archiveDialog = computed(() => this.open('archive'));
  /** The event created by the last "Start event", for the link to its welcome screen. */
  protected readonly started = signal<StartedEvent | null>(null);
  protected readonly showRemoved = signal<Readonly<Record<Column, boolean>>>({
    games: false,
    templates: false,
    events: false,
  });

  protected readonly gameColumn = computed(() =>
    this.column(this.shown().games, 'games', (game) => ({
      game,
      tags: gameTags(game, this.i18n),
    })),
  );
  protected readonly templateColumn = computed(() =>
    this.column(this.shown().templates, 'templates', (template) => {
      const total = template.agenda.reduce((sum, item) => sum + templateItemSeconds(item), 0);
      return {
        template,
        summary: templateSummary(template, this.i18n),
        strip: template.agenda.map((item) => ({
          share: templateItemSeconds(item) / total,
          match: item.game !== null,
        })),
      };
    }),
  );
  protected readonly eventColumn = computed(() =>
    this.column(this.shown().events, 'events', (event) => ({
      event,
      card: eventCard(event, this.i18n),
    })),
  );

  constructor() {
    void this.init();
    const timer = setInterval(() => void this.refresh(), refreshMs);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** Loads the page; a browser without an admin PIN on the server is asked to set one. */
  private async init(): Promise<void> {
    await this.session.verify();
    await this.load();
    if (!this.session.unlocked() && (await this.session.firstRun()))
      this.dialog.set({ kind: 'unlock', first: true });
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    try {
      await this.read();
    } catch (error) {
      this.loadError.set(this.i18n.error(error));
    }
  }

  /** Reads everything again (every few seconds, and when the window gets the focus); a failure keeps what it shows. */
  protected async refresh(): Promise<void> {
    if (!this.loaded()) return;
    try {
      await this.read();
    } catch {
      // Shown again with the next refresh; the actions say what failed
    }
  }

  // ----- Unlocking -----

  protected async openUnlock(): Promise<void> {
    this.dialog.set({ kind: 'unlock', first: await this.session.firstRun() });
  }

  protected unlocked(): void {
    this.dialog.set(null);
    void this.refresh();
  }

  protected lock(): void {
    this.session.lock();
    void this.refresh();
  }

  // ----- Actions -----

  protected toggleRemoved(column: Column): void {
    this.showRemoved.update((shown) => ({ ...shown, [column]: !shown[column] }));
  }

  /** "Remove" / "Restore" of a game, template or event: reversible, so without a confirmation. */
  protected setActive(column: Column, id: string, active: boolean): Promise<void> {
    const url = `/api/admin/${column}/${id}`;
    return this.act(id, () =>
      active ? this.session.run('POST', `${url}/restore`) : this.session.run('DELETE', url),
    );
  }

  protected askStart(template: TemplateDocument): void {
    this.dialog.set({ kind: 'start', template });
  }

  protected eventStarted(event: StartedEvent): void {
    this.dialog.set(null);
    this.started.set(event);
    void this.refresh();
  }

  protected askArchive(event: EventSummary): void {
    this.dialog.set({ kind: 'archive', event });
  }

  protected async archiveEvent(event: EventSummary): Promise<void> {
    await this.act(event.id, async () => {
      await this.session.run('POST', `/api/admin/events/${event.id}/archive`);
      this.dialog.set(null);
    });
  }

  protected closeDialog(): void {
    this.dialog.set(null);
    this.notice.set(null);
  }

  protected dismissNotice(): void {
    this.notice.set(null);
  }

  protected closeStarted(): void {
    this.started.set(null);
  }

  /** "7 photos" of an event which has photos. */
  protected photos(event: EventSummary): string {
    return this.i18n.t('admin.photos', { count: event.photoCount });
  }

  /** Runs the action of an item once at a time, then reads the page again; a failure is shown above the columns. */
  private async act(id: string, action: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(id);
    this.notice.set(null);
    try {
      await action();
      await this.refresh();
    } catch (error) {
      this.notice.set(this.i18n.error(error));
    } finally {
      this.busy.set(null);
    }
  }

  /**
   * Reads the columns. Reads may overlap (the timer, the focus, an action): an answer older than the one shown is
   * dropped, so a slow read started before a removal cannot bring the removed card back.
   */
  private async read(): Promise<void> {
    const token = this.session.token();
    const number = ++this.reads;
    const [games, templates, events] = await Promise.all([
      this.api.get<GameDocument[]>('/api/admin/games'),
      this.api.get<TemplateDocument[]>('/api/admin/templates'),
      // The admin session also sees the totals between the finish and the reveal
      this.api.get<EventSummary[]>('/api/admin/events', { token }),
    ]);
    if (number < this.shownRead) return;
    this.shownRead = number;
    this.library.set({ games, templates, events });
  }

  /** The library the columns show: they are only shown once it was read. */
  private shown(): Library {
    return this.library()!;
  }

  private open<K extends Dialog['kind']>(kind: K): Extract<Dialog, { kind: K }> | null {
    const dialog = this.dialog();
    return dialog?.kind === kind ? (dialog as Extract<Dialog, { kind: K }>) : null;
  }

  /** The items of a column: the active ones, and the removed ones (greyed out) when they are shown. */
  private column<T extends { readonly isActive: boolean }, R>(
    items: readonly T[],
    column: Column,
    map: (item: T) => R,
  ): { readonly items: R[]; readonly active: number; readonly removed: number } {
    const removed = items.filter((item) => !item.isActive).length;
    const shown = this.showRemoved()[column] ? items : items.filter((item) => item.isActive);
    return { items: shown.map(map), active: items.length - removed, removed };
  }
}
