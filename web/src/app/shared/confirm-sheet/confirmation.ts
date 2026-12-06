import { computed, inject, Injectable, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n';

/** An action to confirm with the confirmation sheet. */
export interface ConfirmRequest {
  title: string;
  /** What the action does, e.g. "Time left becomes 22:47, the match ends at 18:40 instead of 18:30". */
  detail: string;
  /** The text on the slider, e.g. "Slide to end the match". */
  slideLabel: string;
  /** The accent of the sheet and the knob (e.g. a team color). */
  color?: string;
  /** The track behind the knob. */
  tint?: string;
  /**
   * Runs once the slide completes. The sheet stays open with the slider locked until it finishes, then closes; if
   * it fails, the sheet shows the error and the slider comes back, to try again or cancel.
   */
  action: () => Promise<unknown>;
}

interface Pending {
  request: ConfirmRequest;
  resolve: (confirmed: boolean) => void;
}

/**
 * The confirmation sheet of the phones (`app-confirm-sheet` in the app shell shows it): tapping an action which
 * greatly changes the game opens the sheet with its effect and a slide to confirm. Cancel, a tap outside the sheet
 * or Escape close it without doing anything.
 */
@Injectable({ providedIn: 'root' })
export class Confirmation {
  private readonly i18n = inject(I18n);
  private readonly pending = signal<Pending | null>(null);
  private readonly running = signal(false);
  private readonly failure = signal<string | null>(null);

  /** The request on the sheet, null while it is closed. */
  readonly request = computed(() => this.pending()?.request ?? null);
  /** The confirmed action is running. */
  readonly busy = this.running.asReadonly();
  /** Why the last attempt failed, translated. */
  readonly error = this.failure.asReadonly();

  /**
   * Opens the sheet for `request` (instead of one which is open). Resolves true once the action succeeded, false
   * when the sheet was cancelled. While an action runs, nothing else opens (a double tap on the button behind).
   */
  open(request: ConfirmRequest): Promise<boolean> {
    if (this.running()) return Promise.resolve(false);
    this.pending()?.resolve(false);
    this.failure.set(null);
    return new Promise((resolve) => this.pending.set({ request, resolve }));
  }

  /** Closes the sheet without the action; not while it runs (it may already have reached the server). */
  cancel(): void {
    const pending = this.pending();
    if (!pending || this.running()) return;
    this.pending.set(null);
    pending.resolve(false);
  }

  /** The slide completed: runs the action. */
  async confirm(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.running()) return;
    this.running.set(true);
    this.failure.set(null);
    try {
      await pending.request.action();
      this.pending.set(null);
      pending.resolve(true);
    } catch (error) {
      this.failure.set(this.i18n.error(error));
    } finally {
      this.running.set(false);
    }
  }
}
