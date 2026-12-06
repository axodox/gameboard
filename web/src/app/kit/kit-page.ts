import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ApiError } from '../core/api/api-error';
import { I18n } from '../core/i18n/i18n';
import { ClockPipe, NumberPipe, SignedPipe, TranslatePipe } from '../core/i18n/pipes';
import { Confirmation } from '../shared/confirm-sheet/confirmation';
import { LanguageToggle } from '../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';
import { PinDots, PinKeypad, pinMinLength } from '../shared/pin-keypad/pin-keypad';
import { SlideToConfirm } from '../shared/slide-to-confirm/slide-to-confirm';

/** How long the confirmed action of the sample sheet takes, like a command over the Wi-Fi. */
export const sampleActionMs = 800;

/**
 * The UI kit (`/kit`): the shared phone controls on a page of their own, to try them on the event phones before the
 * event (touch, screen size, language). Nothing here talks to an event.
 */
@Component({
  selector: 'app-kit-page',
  imports: [
    PhoneLayout,
    LanguageToggle,
    SlideToConfirm,
    PinKeypad,
    PinDots,
    TranslatePipe,
    NumberPipe,
    SignedPipe,
    ClockPipe,
  ],
  template: `
    <app-phone-layout>
      <header>
        <div class="top">
          <span class="sub">{{ 'app.name' | t }}</span>
          <app-language-toggle />
        </div>
        <h1 class="num">{{ 'kit.title' | t }}</h1>
        <p>{{ 'kit.intro' | t }}</p>
      </header>

      <section class="card">
        <span class="label">{{ 'kit.slide' | t }}</span>
        <app-slide-to-confirm
          [label]="'kit.slideRight' | t"
          color="#FF8A3D"
          tint="rgba(255, 138, 61, 0.2)"
          [done]="approved()"
          (doneChange)="approved.set($event)"
        />
        <app-slide-to-confirm
          [label]="'kit.slideLeft' | t"
          color="var(--pink)"
          tint="rgba(255, 143, 163, 0.18)"
          direction="left"
          [done]="rejected()"
          (doneChange)="rejected.set($event)"
        />
        <button
          type="button"
          class="btn"
          [disabled]="!approved() && !rejected()"
          (click)="approved.set(false); rejected.set(false)"
        >
          {{ 'kit.slideReset' | t }}
        </button>
      </section>

      <section class="card">
        <span class="label">{{ 'kit.sheet' | t }}</span>
        <button type="button" class="btn" (click)="openSheet()">{{ 'kit.sheetOpen' | t }}</button>
        <label class="check">
          <input type="checkbox" [checked]="failNext()" (change)="setFailNext($event)" />
          {{ 'kit.sheetFail' | t }}
        </label>
        @if (sheetResult(); as result) {
          <span class="result">{{ 'kit.sheetResult' | t: { result: (result | t) } }}</span>
        }
      </section>

      <section class="card">
        <span class="label">{{ 'kit.numbers' | t }}</span>
        <span class="num numbers"
          >{{ 3040 | num }} · {{ 1240 | num }} · {{ 100 | signed }} · {{ -35 | signed }} ·
          {{ 767 | clock }}</span
        >
      </section>

      <section class="card pin">
        <span class="label">{{ 'kit.pin' | t }}</span>
        <span class="prompt">{{ 'kit.pinPrompt' | t }}</span>
        <app-pin-dots [length]="pin().length" />
        <span class="result">{{ pinMessage() }}</span>
      </section>

      <app-pin-keypad footer [pin]="pin()" (pinChange)="pin.set($event)" (submitted)="checkPin()" />
      <button
        footer
        type="button"
        class="btn btn-primary submit"
        [disabled]="pin().length < minLength"
        (click)="checkPin()"
      >
        {{ 'kit.submit' | t }}
      </button>
    </app-phone-layout>
  `,
  styles: `
    header {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 12px;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .sub {
      font-size: 13px;
      color: var(--text-3);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    p {
      margin: 4px 0 0;
      font-size: 14px;
      line-height: 1.45;
      color: var(--text-3);
    }
    .check {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      color: var(--text-2);
    }
    .check input {
      width: 20px;
      height: 20px;
      accent-color: var(--text);
    }
    .result,
    .prompt {
      min-height: 20px;
      font-size: 14px;
      color: var(--text-2);
      text-align: center;
    }
    .numbers {
      font-size: 18px;
    }
    .pin {
      align-items: center;
    }
    .pin .label {
      align-self: flex-start;
    }
    .submit {
      height: 54px;
      font-size: 17px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KitPage {
  private readonly confirmation = inject(Confirmation);
  private readonly i18n = inject(I18n);

  protected readonly minLength = pinMinLength;
  protected readonly approved = signal(false);
  protected readonly rejected = signal(false);
  protected readonly failNext = signal(false);
  protected readonly sheetResult = signal<'kit.confirmed' | 'kit.cancelled' | null>(null);
  protected readonly pin = signal('');
  protected readonly pinMessage = signal('');

  protected async openSheet(): Promise<void> {
    const confirmed = await this.confirmation.open({
      title: this.i18n.t('kit.sheetTitle'),
      detail: this.i18n.t('kit.sheetDetail'),
      slideLabel: this.i18n.t('kit.sheetSlide'),
      color: '#FFD27A',
      tint: 'rgba(255, 210, 122, 0.18)',
      action: () => this.sampleAction(),
    });
    this.sheetResult.set(confirmed ? 'kit.confirmed' : 'kit.cancelled');
  }

  protected setFailNext(event: Event): void {
    this.failNext.set((event.target as HTMLInputElement).checked);
  }

  protected checkPin(): void {
    this.pinMessage.set(this.i18n.t('kit.pinEntered', { count: this.pin().length }));
    this.pin.set('');
  }

  /** Waits like a command; fails without an answer when "The next confirmation fails" is on. */
  private async sampleAction(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, sampleActionMs));
    if (this.failNext()) {
      this.failNext.set(false);
      throw new ApiError(0, null);
    }
  }
}
