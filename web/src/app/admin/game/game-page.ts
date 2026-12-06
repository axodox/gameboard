import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import { CommandId } from '../../core/api/command-id';
import { GameDocument, TemplateDocument } from '../../core/api/library';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { AdminSession } from '../admin-session';
import { ConflictBanner } from '../shared/conflict-banner';
import { EditorHeader } from '../shared/editor-header';
import { EditorLock } from '../shared/editor-lock';
import { LeaveDialog, LeavesSafely, UnsavedChanges } from '../shared/unsaved-changes';
import { GameEditor } from './game-editor';
import { gameProblem, newGame, trimGame } from './game-rules';

/** The id in the address of a game which is not saved yet. */
export const newGameId = 'new';

/**
 * The game editor page (`/admin/games/:game`, `new` for a new game): the game of the library with Save and Discard.
 * Event templates and started events keep their own copies, so saving changes only later copies.
 */
@Component({
  selector: 'app-game-page',
  imports: [
    RouterLink,
    TranslatePipe,
    GameEditor,
    EditorHeader,
    EditorLock,
    LeaveDialog,
    ConflictBanner,
  ],
  template: `
    <app-editor-header
      [back]="'admin.games' | t"
      [title]="draft()?.name || ('gameEditor.newGame' | t)"
      [sub]="sub()"
      [editable]="!!draft() && session.unlocked()"
      [dirty]="dirty()"
      [justSaved]="justSaved()"
      [busy]="busy()"
      [saveLabel]="'gameEditor.save' | t"
      (save)="save()"
      (discard)="discard()"
    />
    @if (conflict()) {
      <app-conflict-banner
        [message]="'errors.game.changed' | t"
        [busy]="busy()"
        (reload)="retry()"
        (overwrite)="save(true)"
      />
    } @else if (error(); as message) {
      <p class="banner error" role="alert">
        <span>{{ message }}</span>
      </p>
    }
    @if (draft(); as game) {
      @if (session.unlocked()) {
        <app-game-editor [game]="game" (gameChange)="change($event)" [savedRules]="savedRules()" />
      } @else {
        <app-editor-lock />
      }
    } @else if (missing()) {
      <p class="banner warning" role="alert">
        <span>{{ 'gameEditor.notFound' | t }}</span>
        <a class="btn small" routerLink="/admin">{{ 'editor.toLibrary' | t }}</a>
      </p>
    } @else if (error()) {
      <button type="button" class="btn retry" (click)="retry()">{{ 'common.tryAgain' | t }}</button>
    } @else {
      <p class="loading">{{ 'common.loading' | t }}</p>
    }
    <app-leave-dialog [changes]="unsaved" />
  `,
  styleUrls: ['../shared/admin-page.css', '../shared/admin.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamePage implements LeavesSafely {
  protected readonly session = inject(AdminSession);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly commandId = new CommandId();
  private readonly editor = viewChild(GameEditor);
  /** The tag of the saved version the draft was made on (null for a new game), which saving sends. */
  private etag: string | null = null;

  /** The id of the game (route parameter), `new` for a new one. */
  readonly game = input.required<string>();

  /** The saved version, null for a new game. */
  protected readonly saved = signal<GameDocument | null>(null);
  /** The game as it was when the editor opened, for a new game the empty one (what Discard goes back to). */
  private readonly base = signal<GameDocument | null>(null);
  protected readonly draft = signal<GameDocument | null>(null);
  /** The number of event templates with a match of this game. */
  protected readonly usage = signal(0);
  protected readonly missing = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Another window saved the game meanwhile: load its version, or save over it. */
  protected readonly conflict = signal(false);
  protected readonly busy = signal(false);
  protected readonly justSaved = signal(false);
  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.saved() ?? this.base()),
  );
  protected readonly savedRules = computed(
    () => new Set(this.saved()?.rules.map((rule) => rule.id) ?? []),
  );
  protected readonly unsaved = new UnsavedChanges(this.dirty);
  /** Where the game is used, or that it is new. */
  protected readonly sub = computed(() => {
    if (!this.draft()) return null;
    if (!this.saved()) return this.i18n.t('gameEditor.notSaved');
    const count = this.usage();
    return count ? this.i18n.t('gameEditor.usedIn', { count }) : this.i18n.t('gameEditor.unused');
  });

  constructor() {
    // A new game saved for the first time gets its own address, where it is already loaded
    effect(() => {
      const id = this.game();
      if (untracked(() => this.draft()?.id) !== id) untracked(() => void this.load(id));
    });
  }

  canLeave(): boolean | Promise<boolean> {
    return this.unsaved.canLeave();
  }

  protected change(game: GameDocument): void {
    this.draft.set(game);
    this.justSaved.set(false);
    this.clearError();
  }

  /** "Try again" after a failed load, and "Load the saved version" after a conflict (the draft is dropped). */
  protected retry(): void {
    void this.load(this.game());
  }

  protected discard(): void {
    this.draft.set(this.saved() ?? this.base());
    this.clearError();
  }

  /** Saves the draft; `overwrite` saves it over a version another window saved meanwhile. */
  protected async save(overwrite = false): Promise<void> {
    const sent = this.draft()!;
    const draft = trimGame(sent);
    const problem = gameProblem(draft);
    if (problem) {
      this.error.set(this.i18n.t(problem.key));
      if (problem.ruleId) this.editor()!.selectRule(problem.ruleId);
      return;
    }
    this.busy.set(true);
    this.clearError();
    try {
      this.etag = await this.session.saveDocument(
        `/api/admin/games/${draft.id}`,
        draft,
        this.commandId.for(draft),
        overwrite ? null : this.etag,
      );
      this.saved.set(draft);
      // Changes made while it was sent stay unsaved
      if (this.draft() === sent) this.draft.set(draft);
      this.justSaved.set(true);
      if (this.game() === newGameId)
        void this.unsaved.move(() =>
          this.router.navigate(['/admin/games', draft.id], { replaceUrl: true }),
        );
    } catch (error) {
      if (error instanceof ApiError && !error.isOffline) this.commandId.reset();
      this.conflict.set(error instanceof ApiError && error.code === 'game.changed');
      this.error.set(this.i18n.error(error));
    } finally {
      this.busy.set(false);
    }
  }

  private clearError(): void {
    this.error.set(null);
    this.conflict.set(false);
  }

  private async load(id: string): Promise<void> {
    this.clearError();
    this.missing.set(false);
    if (id === newGameId) {
      const game = newGame();
      this.base.set(game);
      this.draft.set(game);
      return;
    }
    try {
      const [{ body: game, etag }, templates] = await Promise.all([
        this.session.readDocument<GameDocument>(`/api/admin/games/${id}`),
        this.session.read<TemplateDocument[]>('/api/admin/templates'),
      ]);
      this.etag = etag;
      this.usage.set(
        templates.filter((template) => template.agenda.some((item) => item.game?.id === id)).length,
      );
      this.saved.set(game);
      this.base.set(game);
      this.draft.set(game);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'game.notFound') this.missing.set(true);
      else this.error.set(this.i18n.error(error));
    }
  }
}
