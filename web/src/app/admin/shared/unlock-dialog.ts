import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { ApiError } from '../../core/api/api-error';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { AdminSession } from '../admin-session';
import { AdminDialog } from './admin-dialog';

/** The shortest and longest PIN (`Pin` on the server). */
export const pinLength = { min: 6, max: 12 } as const;

/**
 * "Unlock editing" with the admin PIN, or on the first run (no admin PIN yet, or it was reset in the settings window)
 * "Set the admin PIN", entered twice. `done` once editing is unlocked, `closed` for Cancel / "Later".
 */
@Component({
  selector: 'app-unlock-dialog',
  imports: [AdminDialog, TranslatePipe],
  template: `
    <app-admin-dialog
      [title]="(setting() ? 'unlock.setTitle' : 'unlock.title') | t"
      [width]="setting() ? 480 : 440"
      [busy]="busy()"
      (closed)="closed.emit()"
    >
      <p class="text">{{ (setting() ? 'unlock.setText' : 'unlock.text') | t }}</p>
      <form id="unlock-form" (submit)="$event.preventDefault(); submit()">
        <label class="field">
          <span class="label">{{ (setting() ? 'unlock.newPin' : 'unlock.pin') | t }}</span>
          <input
            type="password"
            inputmode="numeric"
            [attr.autocomplete]="setting() ? 'new-password' : 'current-password'"
            [maxLength]="max"
            [class.invalid]="!!error() && !setting()"
            [value]="pin()"
            (input)="typed(pin, $event)"
          />
        </label>
        @if (setting()) {
          <label class="field">
            <span class="label">{{ 'unlock.repeat' | t }}</span>
            <input
              type="password"
              inputmode="numeric"
              autocomplete="new-password"
              [maxLength]="max"
              [class.invalid]="!!error()"
              [value]="repeat()"
              (input)="typed(repeat, $event)"
            />
          </label>
        }
        <span class="error" role="status">{{ error() }}</span>
      </form>
      <button actions type="button" class="btn" [disabled]="busy()" (click)="closed.emit()">
        {{ (setting() ? 'unlock.later' : 'common.cancel') | t }}
      </button>
      <button actions type="submit" form="unlock-form" class="btn btn-primary" [disabled]="busy()">
        {{ (setting() ? 'unlock.setAndUnlock' : 'unlock.unlock') | t }}
      </button>
      @if (!setting()) {
        <p after class="forgot">{{ 'unlock.forgot' | t }}</p>
      }
    </app-admin-dialog>
  `,
  styles: `
    .text {
      margin: 0;
      font-size: 15px;
      line-height: 1.5;
      color: var(--text-2);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    input {
      height: 48px;
      padding: 0 14px;
      border-radius: 12px;
      border: 1px solid var(--line);
      background: var(--bg);
      font-size: 20px;
      letter-spacing: 0.2em;
    }
    input.invalid {
      border-color: var(--red);
    }
    .error {
      min-height: 20px;
      font-size: 14px;
      font-weight: 600;
      color: var(--red);
    }
    .btn {
      height: 40px;
      border-radius: 10px;
    }
    .forgot {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      color: var(--text-4);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UnlockDialog {
  private readonly session = inject(AdminSession);
  private readonly i18n = inject(I18n);

  /** Set the first admin PIN instead of unlocking with it. */
  readonly first = input(false);
  readonly done = output<void>();
  readonly closed = output<void>();

  protected readonly max = pinLength.max;
  protected readonly pin = signal('');
  protected readonly repeat = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /**
   * Setting the PIN rather than unlocking with it: on the first run, and when unlocking finds that no PIN is set
   * (it was reset in the settings window meanwhile); a PIN set elsewhere meanwhile turns it into unlocking.
   */
  protected readonly setting = linkedSignal(() => this.first());

  /** Only digits are kept; typing clears the error. */
  protected typed(field: typeof this.pin, event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.replace(/\D/g, '');
    field.set(input.value);
    this.error.set('');
  }

  /**
   * Submitting needs the submit button, which is disabled while busy (so is the form's Enter key then). A double
   * click sends its second click before the button is disabled: it is ignored.
   */
  protected async submit(): Promise<void> {
    if (this.busy()) return;
    const pin = this.pin();
    if (pin.length < pinLength.min) {
      this.error.set(this.i18n.t('unlock.tooShort'));
      return;
    }
    if (this.setting() && pin !== this.repeat()) {
      this.repeat.set('');
      this.error.set(this.i18n.t('unlock.mismatch'));
      return;
    }
    this.busy.set(true);
    try {
      if (this.setting()) await this.session.setPin(pin);
      else await this.session.unlock(pin);
      this.done.emit();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      this.pin.set('');
      this.repeat.set('');
      if (code === 'pin.alreadySet' || code === 'pin.notSet') {
        this.setting.set(code === 'pin.notSet');
        this.error.set(
          this.i18n.t(code === 'pin.notSet' ? 'unlock.notSet' : 'unlock.setElsewhere'),
        );
      } else {
        this.error.set(this.i18n.error(error));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
