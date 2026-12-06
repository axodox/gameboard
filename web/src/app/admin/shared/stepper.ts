import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * A number with − / + buttons around it (match length, round length, points, bonus, limit). The number can also be
 * typed: it is rounded and kept between `min` and `max`; anything else puts the number back. With `none`, zero is
 * shown as that text ("None") instead of a number.
 */
@Component({
  selector: 'app-stepper',
  template: `
    <button
      type="button"
      class="step"
      [disabled]="value() <= min()"
      [attr.aria-label]="lessLabel()"
      (click)="emit(value() - step())"
    >
      −
    </button>
    <span class="value" [class.signed]="prefix()" [class.negative]="prefix() === '−'">
      @if (prefix()) {
        <span class="sign num" aria-hidden="true">{{ prefix() }}</span>
      }
      <input
        type="number"
        class="num"
        [min]="min()"
        [max]="max()"
        [step]="step()"
        [value]="none() && value() === 0 ? '' : value()"
        [placeholder]="none()"
        [attr.aria-label]="label()"
        (change)="typed($event)"
      />
      @if (unit()) {
        <span class="affix" aria-hidden="true">{{ unit() }}</span>
      }
    </span>
    <button
      type="button"
      class="step"
      [disabled]="value() >= max()"
      [attr.aria-label]="moreLabel()"
      (click)="emit(value() + step())"
    >
      +
    </button>
  `,
  styles: `
    :host {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .step {
      flex: none;
      width: 40px;
      height: 40px;
      border-radius: 10px;
      border: none;
      background: var(--surface-2);
      font-size: 20px;
      font-weight: 600;
    }
    .step:disabled {
      color: var(--text-4);
    }
    .value {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 4px;
      min-width: 96px;
    }
    input {
      width: 64px;
      height: 40px;
      padding: 0 6px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      text-align: center;
      font-size: 20px;
      font-weight: 700;
      -moz-appearance: textfield;
    }
    input::-webkit-inner-spin-button,
    input::-webkit-outer-spin-button {
      -webkit-appearance: none;
    }
    input:hover,
    input:focus {
      border-color: var(--line);
      background: var(--bg);
    }
    input::placeholder {
      color: var(--text-2);
      font-size: 16px;
      font-weight: 600;
    }
    .affix {
      font-size: 15px;
      font-weight: 600;
      color: var(--text-2);
    }
    /* A signed number reads as one, "+10" or "−20" (in the penalty color), like the points of the rule list: the sign
       has the number's type, and the field is as wide as its digits */
    .signed {
      gap: 0;
    }
    .sign {
      font-size: 20px;
      font-weight: 700;
    }
    .signed input {
      field-sizing: content;
      width: auto;
      min-width: 2ch;
      padding: 0 2px;
    }
    .negative .sign,
    .negative input {
      color: var(--pink);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Stepper {
  readonly value = input.required<number>();
  readonly min = input(0);
  readonly max = input(Number.MAX_SAFE_INTEGER);
  readonly step = input(1);
  /** What the number is, for screen readers. */
  readonly label = input.required<string>();
  readonly lessLabel = input.required<string>();
  readonly moreLabel = input.required<string>();
  /** A sign before the number ("+", "−"); a minus shows the number in the penalty color. */
  readonly prefix = input('');
  /** The unit after the number ("min", "s"). */
  readonly unit = input('');
  /** The text for zero ("None"); empty to show 0. */
  readonly none = input('');
  readonly valueChange = output<number>();

  protected emit(value: number): void {
    this.valueChange.emit(Math.min(this.max(), Math.max(this.min(), value)));
  }

  protected typed(event: Event): void {
    const input = event.target as HTMLInputElement;
    // A number field gives '' for anything which is not a number
    const typed = input.value === '' ? (this.none() ? 0 : this.value()) : Number(input.value);
    const value = Math.min(this.max(), Math.max(this.min(), Math.round(typed)));
    // The field shows the value it gets, also when it was put back to the same value as before
    input.value = this.none() && value === 0 ? '' : String(value);
    if (value !== this.value()) this.valueChange.emit(value);
  }
}
