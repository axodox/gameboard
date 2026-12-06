import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  Signal,
  signal,
} from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { AdminDialog } from './admin-dialog';

/** An editor page which may have unsaved changes. */
export interface LeavesSafely {
  canLeave(): boolean | Promise<boolean>;
}

/** Asks an editor with unsaved changes before the page is left within the app (a link, the back button). */
export const unsavedChangesGuard: CanDeactivateFn<LeavesSafely> = (component) =>
  component.canLeave();

/**
 * The unsaved changes of an editor: leaving within the app asks first ("Leave without saving?", see
 * `LeaveDialog`), and closing or reloading the tab gets the browser's own question. Created in an injection
 * context with the editor's `dirty` signal.
 */
export class UnsavedChanges {
  private readonly answer = signal<((leave: boolean) => void) | null>(null);
  /** The editor moves to another address of its own (`move`): no leave. */
  private moving = false;
  /** The question is open. */
  readonly asking = () => this.answer() !== null;

  constructor(private readonly dirty: Signal<boolean>) {
    const window = inject(DOCUMENT).defaultView!;
    const unload = (event: BeforeUnloadEvent) => {
      if (this.dirty()) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('beforeunload', unload));
  }

  /** True at once without changes (or when the editor only moves, see `move`), otherwise once the user answered. */
  canLeave(): boolean | Promise<boolean> {
    if (this.moving || !this.dirty()) return true;
    return new Promise((resolve) => this.answer.set(resolve));
  }

  /**
   * Runs a navigation which keeps the editor (a new game or template saved for the first time gets its own
   * address): the router reuses the page, so changes made while it was saved stay, and nothing is asked.
   */
  async move(navigation: () => Promise<boolean>): Promise<boolean> {
    this.moving = true;
    try {
      return await navigation();
    } finally {
      this.moving = false;
    }
  }

  /** "Discard and leave" (true) or "Keep editing" (false). */
  decide(leave: boolean): void {
    this.answer()!(leave);
    this.answer.set(null);
  }
}

/** The question of `UnsavedChanges` when an editor with unsaved changes is left. */
@Component({
  selector: 'app-leave-dialog',
  imports: [AdminDialog, TranslatePipe],
  template: `
    @if (changes().asking()) {
      <app-admin-dialog [title]="'editor.leaveTitle' | t" (closed)="changes().decide(false)">
        <p class="text">{{ 'editor.leaveText' | t }}</p>
        <button actions type="button" class="btn" (click)="changes().decide(false)">
          {{ 'editor.keepEditing' | t }}
        </button>
        <button actions type="button" class="btn btn-danger" (click)="changes().decide(true)">
          {{ 'editor.leave' | t }}
        </button>
      </app-admin-dialog>
    }
  `,
  styleUrl: './admin.css',
  styles: `
    .text {
      margin: 0;
      font-size: 15px;
      line-height: 1.5;
      color: var(--text-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeaveDialog {
  readonly changes = input.required<UnsavedChanges>();
}
