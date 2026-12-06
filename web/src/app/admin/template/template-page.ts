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
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import { CommandId } from '../../core/api/command-id';
import {
  GameDocument,
  gameSummary,
  parseTimeSpan,
  TemplateDocument,
  TemplateItemDocument,
  timeSpan,
} from '../../core/api/library';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { newId } from '../../core/ids';
import { AdminSession } from '../admin-session';
import { adminGameMode } from '../shared/admin-texts';
import { AddPanel } from '../agenda/add-panel';
import { AgendaList, AgendaRow } from '../agenda/agenda-list';
import { EventDetails } from '../agenda/event-details';
import { agendaSummary, RulesQuery } from '../agenda/agenda-texts';
import { RulesOverlay } from '../agenda/rules-overlay';
import { gameProblem, trimGame } from '../game/game-rules';
import { ConflictBanner } from '../shared/conflict-banner';
import { EditorHeader } from '../shared/editor-header';
import { EditorLock } from '../shared/editor-lock';
import { StartDialog, StartedBanner, StartedEvent } from '../shared/start-dialog';
import { LeaveDialog, LeavesSafely, UnsavedChanges } from '../shared/unsaved-changes';

/** The id in the address of a template which is not saved yet. */
export const newTemplateId = 'new';

/** The start time of a new template. */
export const defaultStartTime = '17:00:00';

/** A new, empty template (two teams, as this version plays). */
export function newTemplate(): TemplateDocument {
  return {
    id: newId(),
    isActive: true,
    name: '',
    description: '',
    plannedStartTime: defaultStartTime,
    maxTeams: 2,
    agenda: [],
  };
}

/** A problem of a template which the server would refuse: the error's key, and the match whose game has it. */
export function templateProblem(
  template: TemplateDocument,
): { readonly key: TranslationKey; readonly itemId?: string } | null {
  if (!template.name) return { key: 'errors.template.nameRequired' };
  if (!template.agenda.some((item) => item.game)) return { key: 'errors.template.noMatch' };
  for (const item of template.agenda) {
    const problem = item.game && gameProblem(item.game);
    if (problem) return { key: problem.key, itemId: item.id };
  }
  return null;
}

/**
 * The event template editor (`/admin/templates/:template`, `new` for a new one): name, description, start time,
 * and the agenda: matches (each with its own copy of a library game, whose rules and length are edited here) and
 * breaks, reordered, resized and removed. "Start event" saves the changes first, then creates an event from it.
 * "Edit rules" opens over the page with `?rules=<item id>`, so the browser's back button closes it.
 */
@Component({
  selector: 'app-template-page',
  imports: [
    RouterLink,
    TranslatePipe,
    EditorHeader,
    EditorLock,
    EventDetails,
    AgendaList,
    AddPanel,
    RulesOverlay,
    StartDialog,
    StartedBanner,
    LeaveDialog,
    ConflictBanner,
  ],
  templateUrl: './template-page.html',
  styleUrls: ['../shared/admin-page.css', '../shared/admin.css', '../agenda/event-editor.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemplatePage implements LeavesSafely {
  protected readonly session = inject(AdminSession);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly commandId = new CommandId();
  private readonly rulesQuery = new RulesQuery();
  /** The tag of the saved version the draft was made on (null for a new template), which saving sends. */
  private etag: string | null = null;

  /** The id of the template (route parameter), `new` for a new one. */
  readonly template = input.required<string>();
  /** The match whose rules are open (query parameter). */
  readonly rules = input<string>();

  protected readonly saved = signal<TemplateDocument | null>(null);
  /** The template as it was when the editor opened (what Discard goes back to). */
  private readonly base = signal<TemplateDocument | null>(null);
  protected readonly draft = signal<TemplateDocument | null>(null);
  /** The games of the library ("Add a match"), null while loading. */
  protected readonly games = signal<readonly GameDocument[] | null>(null);
  protected readonly gamesError = signal<string | null>(null);
  protected readonly missing = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Another window saved the template meanwhile: load its version, or save over it. */
  protected readonly conflict = signal(false);
  protected readonly busy = signal(false);
  protected readonly justSaved = signal(false);
  protected readonly starting = signal(false);
  protected readonly started = signal<StartedEvent | null>(null);
  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.saved() ?? this.base()),
  );
  protected readonly unsaved = new UnsavedChanges(this.dirty);

  protected readonly title = computed(
    () => this.draft()?.name || this.i18n.t('agendaEditor.newTemplate'),
  );
  protected readonly sub = computed(() =>
    this.draft()
      ? this.i18n.t(this.saved() ? 'agendaEditor.template' : 'agendaEditor.templateNotSaved')
      : null,
  );
  // The start time, the rows and the summary are only shown (and asked for) with a draft
  protected readonly startTime = computed(() => this.draft()!.plannedStartTime.slice(0, 5));

  protected readonly rows = computed<readonly AgendaRow[]>(() => {
    const draft = this.draft()!;
    let clock = parseTimeSpan(draft.plannedStartTime);
    let number = 0;
    return draft.agenda.map((item) => {
      const time = this.clockText(clock);
      const seconds = this.seconds(item);
      clock += seconds;
      const base = { id: item.id, time, seconds, fixed: false, now: false };
      if (!item.game)
        return { ...base, kind: 'break', title: this.i18n.t('agenda.break'), sub: '' };
      number++;
      return {
        ...base,
        kind: 'match',
        title: this.i18n.t('agenda.match', { number, game: item.game.name }),
        sub: adminGameMode(gameSummary(item.game), this.i18n),
      };
    });
  });
  protected readonly summary = computed(() => {
    const draft = this.draft()!;
    const end = draft.agenda.reduce(
      (sum, item) => sum + this.seconds(item),
      parseTimeSpan(draft.plannedStartTime),
    );
    return agendaSummary(this.rows(), this.startTime(), this.clockText(end), this.i18n);
  });

  /** The match whose "Edit rules" is open. */
  protected readonly rulesItem = computed(() => {
    const id = this.rules();
    const item = this.draft()?.agenda.find((entry) => entry.id === id && entry.game);
    if (!item) return null;
    const saved = this.saved()?.agenda.find((entry) => entry.id === id)?.game;
    return {
      item,
      title: this.i18n.t('agendaEditor.rulesTitle', {
        item: this.rows().find((row) => row.id === id)!.title,
      }),
      savedRules: new Set(saved?.rules.map((rule) => rule.id) ?? []),
    };
  });

  constructor() {
    // A new template saved for the first time gets its own address, where it is already loaded
    effect(() => {
      const id = this.template();
      if (untracked(() => this.draft()?.id) !== id) untracked(() => void this.load(id));
    });
    void this.loadGames();
  }

  canLeave(): boolean | Promise<boolean> {
    return this.unsaved.canLeave();
  }

  // ----- Details -----

  protected setName(name: string): void {
    this.update((template) => ({ ...template, name }));
  }

  protected setDescription(description: string): void {
    this.update((template) => ({ ...template, description }));
  }

  protected setStartTime(time: string): void {
    this.update((template) => ({ ...template, plannedStartTime: `${time}:00` }));
  }

  // ----- Agenda -----

  protected move(change: { from: number; to: number }): void {
    this.update((template) => {
      const agenda = [...template.agenda];
      moveItemInArray(agenda, change.from, change.to);
      return { ...template, agenda };
    });
  }

  protected remove(id: string): void {
    this.update((template) => ({
      ...template,
      agenda: template.agenda.filter((item) => item.id !== id),
    }));
  }

  protected resize(change: { id: string; seconds: number }): void {
    const length = timeSpan(change.seconds);
    this.updateItem(change.id, (item) =>
      item.game
        ? { ...item, game: { ...item.game, matchLength: length } }
        : { ...item, breakDuration: length },
    );
  }

  protected addMatch(game: GameDocument): void {
    this.update((template) => ({
      ...template,
      agenda: [
        ...template.agenda,
        { id: newId(), game: structuredClone(game), breakDuration: null },
      ],
    }));
  }

  protected addBreak(seconds: number): void {
    this.update((template) => ({
      ...template,
      agenda: [...template.agenda, { id: newId(), game: null, breakDuration: timeSpan(seconds) }],
    }));
  }

  protected openRules(id: string): void {
    this.rulesQuery.open(id);
  }

  protected closeRules(): void {
    this.rulesQuery.close();
  }

  protected changeGame(id: string, game: GameDocument): void {
    this.updateItem(id, (item) => ({ ...item, game }));
  }

  // ----- Saving and starting -----

  protected discard(): void {
    this.draft.set(this.saved() ?? this.base());
    this.clearError();
  }

  /** Saves the draft; `overwrite` saves it over a version another window saved meanwhile. */
  protected async save(overwrite = false): Promise<void> {
    if (!this.check()) return;
    this.busy.set(true);
    try {
      await this.persist(overwrite);
    } catch (error) {
      this.error.set(this.i18n.error(error));
    } finally {
      this.busy.set(false);
    }
  }

  /** "Start event": a template the server would refuse says why instead. */
  protected askStart(): void {
    if (this.check()) this.starting.set(true);
  }

  /** What the start dialog runs first: the changes are saved, so the event gets them. */
  protected readonly saveFirst = computed(() => (this.dirty() ? () => this.persist() : null));

  protected eventStarted(event: StartedEvent): void {
    this.starting.set(false);
    this.started.set(event);
  }

  protected closeStart(): void {
    this.starting.set(false);
  }

  protected closeStarted(): void {
    this.started.set(null);
  }

  /** "Try again" after a failed load, and "Load the saved version" after a conflict (the draft is dropped). */
  protected retry(): void {
    void this.load(this.template());
  }

  protected loadGames(): Promise<void> {
    this.gamesError.set(null);
    return this.session
      .read<GameDocument[]>('/api/admin/games')
      .then((games) => this.games.set(games))
      .catch((error: unknown) => this.gamesError.set(this.i18n.error(error)));
  }

  /** Whether the template can be saved; if not, the page says why (and opens the rules of the match concerned). */
  private check(): boolean {
    const problem = templateProblem(this.trimmed(this.draft()!));
    this.conflict.set(false);
    this.error.set(problem && this.i18n.t(problem.key));
    if (problem?.itemId) this.openRules(problem.itemId);
    return !problem;
  }

  /**
   * Saves the draft (`overwrite`: over a version another window saved meanwhile): changes made while it is sent stay
   * unsaved. A conflict (also when "Start event" saves first) leaves the page offering to load or overwrite.
   */
  private async persist(overwrite = false): Promise<void> {
    const sent = this.draft()!;
    const template = this.trimmed(sent);
    this.clearError();
    try {
      this.etag = await this.session.saveDocument(
        `/api/admin/templates/${template.id}`,
        template,
        this.commandId.for(template),
        overwrite ? null : this.etag,
      );
    } catch (error) {
      if (error instanceof ApiError && !error.isOffline) this.commandId.reset();
      this.conflict.set(error instanceof ApiError && error.code === 'template.changed');
      throw error;
    }
    this.saved.set(template);
    if (this.draft() === sent) this.draft.set(template);
    this.justSaved.set(true);
    if (this.template() === newTemplateId)
      void this.unsaved.move(() =>
        this.router.navigate(['/admin/templates', template.id], {
          replaceUrl: true,
          queryParamsHandling: 'preserve',
        }),
      );
  }

  private clearError(): void {
    this.error.set(null);
    this.conflict.set(false);
  }

  private async load(id: string): Promise<void> {
    this.clearError();
    this.missing.set(false);
    if (id === newTemplateId) {
      const template = newTemplate();
      this.base.set(template);
      this.draft.set(template);
      return;
    }
    try {
      const { body: template, etag } = await this.session.readDocument<TemplateDocument>(
        `/api/admin/templates/${id}`,
      );
      this.etag = etag;
      this.saved.set(template);
      this.base.set(template);
      this.draft.set(template);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'template.notFound') this.missing.set(true);
      else this.error.set(this.i18n.error(error));
    }
  }

  private update(change: (template: TemplateDocument) => TemplateDocument): void {
    this.draft.update((template) => change(template!));
    this.justSaved.set(false);
    this.clearError();
  }

  private updateItem(
    id: string,
    change: (item: TemplateItemDocument) => TemplateItemDocument,
  ): void {
    this.update((template) => ({
      ...template,
      agenda: template.agenda.map((item) => (item.id === id ? change(item) : item)),
    }));
  }

  private seconds(item: TemplateItemDocument): number {
    return parseTimeSpan(item.game ? item.game.matchLength : item.breakDuration!);
  }

  /** The time of day `seconds` after midnight, as the language writes it ("17:30", "5:30 PM"). */
  private clockText(seconds: number): string {
    return this.i18n.timeOfDay(new Date(2000, 0, 1, 0, 0, seconds));
  }

  /** The texts as the server keeps them (without spaces around them). */
  private trimmed(template: TemplateDocument): TemplateDocument {
    return {
      ...template,
      name: template.name.trim(),
      description: template.description.trim(),
      agenda: template.agenda.map((item) =>
        item.game ? { ...item, game: trimGame(item.game) } : item,
      ),
    };
  }
}
