import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';

/** The shortest and longest PINs (the server's rule: 6 to 12 digits). */
export const pinMinLength = 6;
export const pinMaxLength = 12;

/**
 * The numeric keypad of the sign in pages (team and referee PINs). It edits `pin`; a physical keyboard works too
 * (digits, Backspace, Enter for `submitted`), unless a text field has the focus or a modal dialog (the confirmation
 * sheet, a connection popup) is open. The page shows the digits with `app-pin-dots` and puts the keypad with its
 * submit button in the fixed footer. On a phone held sideways the keys go in two rows, so the PIN stays in view.
 */
@Component({
  selector: 'app-pin-keypad',
  imports: [TranslatePipe],
  host: {
    role: 'group',
    '[attr.aria-label]': "i18n.t('pin.keypad')",
    '(document:keydown)': 'onKey($event)',
  },
  template: `
    @for (key of keys; track $index) {
      @if (key === '') {
        <span></span>
      } @else if (key === 'del') {
        <button
          type="button"
          class="del"
          [disabled]="disabled() || pin() === ''"
          [attr.aria-label]="'pin.delete' | t"
          (click)="remove()"
        >
          ⌫
        </button>
      } @else {
        <button
          type="button"
          class="num"
          [disabled]="disabled() || full()"
          [attr.aria-label]="'pin.digit' | t: { digit: key }"
          (click)="add(key)"
        >
          {{ key }}
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    button {
      height: 62px;
      border: none;
      border-radius: 16px;
      background: var(--surface);
      color: var(--text);
      font-size: 26px;
      font-weight: 600;
      touch-action: manipulation;
      user-select: none;
    }
    button:active:not(:disabled) {
      background: var(--surface-2);
    }
    button:disabled {
      color: var(--line);
    }
    .del {
      background: transparent;
      color: var(--text-2);
      font-size: 22px;
    }
    @media (max-height: 700px) {
      button {
        height: 52px;
      }
    }
    @media (max-height: 480px) and (orientation: landscape) {
      :host {
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 8px;
      }
      button {
        height: 44px;
        font-size: 22px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PinKeypad {
  protected readonly i18n = inject(I18n);
  private readonly document = inject(DOCUMENT);
  readonly pin = model('');
  readonly disabled = input(false);
  readonly submitted = output<void>();

  protected readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  protected readonly full = computed(() => this.pin().length >= pinMaxLength);

  protected add(digit: string): void {
    if (!this.disabled() && !this.full()) this.pin.update((pin) => pin + digit);
  }

  protected remove(): void {
    if (!this.disabled()) this.pin.update((pin) => pin.slice(0, -1));
  }

  protected onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest('input, textarea, select, [contenteditable]') ||
      this.document.querySelector('[aria-modal="true"]') ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    if (/^[0-9]$/.test(event.key)) this.add(event.key);
    else if (event.key === 'Backspace') this.remove();
    else if (event.key === 'Enter' && !this.disabled() && this.pin().length >= pinMinLength)
      this.submitted.emit();
    else return;
    event.preventDefault();
  }
}

/** The entered digits of a PIN as dots: at least 6, one more for every further digit; red on an error. */
@Component({
  selector: 'app-pin-dots',
  host: { role: 'status', '[attr.aria-label]': "i18n.t('pin.digitsEntered', { count: length() })" },
  template: `
    @for (dot of dots(); track $index) {
      <span [class.on]="dot" [class.error]="error()"></span>
    }
  `,
  styles: `
    :host {
      display: flex;
      gap: 12px;
      height: 20px;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
    }
    span {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 2px solid var(--line);
    }
    .on {
      border-color: var(--text);
      background: var(--text);
    }
    .on.error {
      border-color: var(--red);
      background: var(--red);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PinDots {
  protected readonly i18n = inject(I18n);
  /** The number of digits entered. */
  readonly length = input.required<number>();
  readonly error = input(false);

  protected readonly dots = computed(() =>
    Array.from({ length: Math.max(pinMinLength, this.length()) }, (_, i) => i < this.length()),
  );
}
