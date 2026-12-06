import { DOCUMENT } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';
import { SlideToConfirm } from '../slide-to-confirm/slide-to-confirm';
import { Confirmation } from './confirmation';

/**
 * The confirmation sheet at the bottom of the screen (see `Confirmation`): the effect of the action, Cancel in its
 * header, and the slider as its last element. One instance lives in the app shell.
 *
 * It is modal: the focus moves to Cancel when it opens, Tab stays inside it, and the focus goes back to what opened
 * it when it closes.
 */
@Component({
  selector: 'app-confirm-sheet',
  imports: [SlideToConfirm, TranslatePipe],
  host: {
    '(document:keydown.escape)': 'confirmation.cancel()',
    '(document:keydown)': 'keepFocus($event)',
  },
  template: `
    @if (confirmation.request(); as request) {
      <div class="backdrop" (click)="confirmation.cancel()"></div>
      <section
        #sheet
        class="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-detail"
        [style.border-top-color]="request.color ?? 'var(--text)'"
      >
        <div class="head">
          <div class="texts">
            <h2 id="confirm-title" class="num">{{ request.title }}</h2>
            <p id="confirm-detail">{{ request.detail }}</p>
          </div>
          <button
            type="button"
            class="cancel"
            [disabled]="confirmation.busy()"
            (click)="confirmation.cancel()"
          >
            {{ 'common.cancel' | t }}
          </button>
        </div>
        @if (confirmation.error(); as error) {
          <p class="error" role="alert">{{ error }}</p>
        }
        <app-slide-to-confirm
          #slider
          [label]="request.slideLabel"
          [color]="request.color ?? 'var(--text)'"
          [tint]="request.tint ?? 'rgba(242, 244, 248, 0.12)'"
          [busy]="confirmation.busy()"
          (doneChange)="$event && confirm(slider)"
        />
      </section>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(5, 7, 10, 0.6);
      animation: fade 0.15s ease-out;
    }
    .sheet {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 51;
      max-width: 520px;
      margin: 0 auto;
      padding: 20px 16px max(24px, env(safe-area-inset-bottom));
      border-radius: 24px 24px 0 0;
      border-top: 2px solid;
      background: var(--surface);
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
      gap: 14px;
      animation: rise 0.2s ease-out;
    }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .texts {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
    }
    p {
      margin: 0;
      font-size: 14px;
      line-height: 1.45;
      color: var(--text-2);
    }
    .error {
      color: var(--red);
      font-weight: 600;
    }
    .cancel {
      flex: none;
      height: 36px;
      padding: 0 12px;
      border: none;
      border-radius: 10px;
      background: var(--surface-2);
      color: var(--text);
      font-size: 14px;
      font-weight: 600;
    }
    .cancel:disabled {
      color: var(--text-4);
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
    @keyframes rise {
      from {
        transform: translateY(100%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmSheet {
  protected readonly confirmation = inject(Confirmation);
  private readonly document = inject(DOCUMENT);
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  /** What had the focus before the sheet opened. */
  private opener: HTMLElement | null = null;

  constructor() {
    afterRenderEffect(() => {
      const sheet = this.sheet()?.nativeElement;
      if (sheet) {
        this.opener = this.document.activeElement as HTMLElement | null;
        sheet.querySelector<HTMLElement>('.cancel')!.focus();
      } else {
        this.opener?.focus();
        this.opener = null;
      }
    });
  }

  /** Tab and Shift+Tab go round the controls of the open sheet instead of reaching the page behind it. */
  protected keepFocus(event: KeyboardEvent): void {
    const sheet = this.sheet()?.nativeElement;
    if (event.key !== 'Tab' || !sheet) return;
    // While the action runs, Cancel and the knob are disabled: the focus stays where it is
    const controls = Array.from(
      sheet.querySelectorAll<HTMLElement>('button:enabled, [tabindex="0"]'),
    );
    const active = this.document.activeElement;
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (sheet.contains(active) && active !== edge && controls.length > 0) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }

  /** The slide completed: the knob stays at the end while the action runs, and comes back if it failed. */
  protected async confirm(slider: SlideToConfirm): Promise<void> {
    await this.confirmation.confirm();
    // On success the sheet closes, so resetting the slider only matters after a failure
    slider.reset();
  }
}
