import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { LanguageToggle } from '../../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { PinEntry } from '../../shared/pin-keypad/pin-entry';
import { PinDots, PinKeypad } from '../../shared/pin-keypad/pin-keypad';
import { RefereeContext } from '../referee-context';

/** The screens "Sign in again" returns to after the sign in (`?then=`); any other goes to the event control. */
export const returnScreens: readonly string[] = ['certify', 'agenda'];

/**
 * The referee link opened on a phone without a referee session: setting the referee PIN (entered twice) while none is
 * set (whoever sets it becomes the referee), signing in with it otherwise. Signing in signs out the referee's other
 * phone.
 */
@Component({
  selector: 'app-referee-sign-in',
  imports: [PhoneLayout, PinKeypad, PinDots, LanguageToggle, TranslatePipe],
  template: `
    <app-phone-layout>
      <header>
        <div class="top">
          <span class="sub">{{
            'referee.subtitle' | t: { event: context.view()?.name ?? '' }
          }}</span>
          <app-language-toggle />
        </div>
        @if (context.view()) {
          <h1 class="num">{{ (setting() ? 'referee.setTitle' : 'referee.signInTitle') | t }}</h1>
          @if (setting() && !entry.done()) {
            <p class="intro">{{ 'referee.setIntro' | t }}</p>
          }
        }
      </header>
      @if (context.view()) {
        <section class="entry">
          <span class="prompt">{{ entry.prompt() | t }}</span>
          <app-pin-dots [length]="entry.pin().length" [error]="!!entry.error()" />
          <span
            class="message"
            [class.error]="!!entry.error() || entry.locked()"
            [class.ok]="entry.done()"
            role="status"
            >{{ entry.message() }}</span
          >
        </section>
        @if (!entry.done()) {
          <span class="footnote">{{
            (setting() ? 'referee.setNote' : 'referee.signInNote') | t
          }}</span>
        }
      } @else {
        <p class="loading">{{ 'common.loading' | t }}</p>
      }
      <!-- Projected as a whole: the blocks inside have several elements -->
      <ng-container ngProjectAs="[footer]">
        @if (entry.done()) {
          <button type="button" class="btn btn-primary submit" (click)="home()">
            {{ 'referee.continue' | t }}
          </button>
        } @else if (context.view()) {
          <app-pin-keypad
            [pin]="entry.pin()"
            (pinChange)="entry.type($event)"
            [disabled]="entry.busy() || entry.locked()"
            (submitted)="entry.submit()"
          />
          <button
            type="button"
            class="btn btn-primary submit"
            [disabled]="!entry.canSubmit()"
            (click)="entry.submit()"
          >
            {{ entry.submitLabel() | t }}
          </button>
        }
      </ng-container>
    </app-phone-layout>
  `,
  styles: `
    header {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 12px;
      /* Names of up to 40 characters without a space break anywhere rather than run off the screen */
      overflow-wrap: anywhere;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .sub {
      min-width: 0;
      font-size: 13px;
      color: var(--text-3);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    .intro {
      margin: 4px 0 0;
      font-size: 14px;
      line-height: 1.45;
      color: var(--text-3);
    }
    .entry {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      padding-top: 8px;
      text-align: center;
    }
    .prompt {
      font-size: 16px;
      color: var(--text-2);
    }
    .message {
      min-height: 20px;
      font-size: 14px;
      font-weight: 600;
      color: var(--text-4);
    }
    .message.error {
      color: var(--red);
    }
    .message.ok {
      color: var(--green);
    }
    .footnote {
      font-size: 13px;
      line-height: 1.45;
      color: var(--text-3);
      text-align: center;
    }
    .loading {
      margin: auto;
      color: var(--text-3);
    }
    .submit {
      height: 54px;
      font-size: 17px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereeSignIn {
  /** The screen to return to after signing in (`?then=certify` after "Sign in again" there). */
  readonly then = input<string>();

  protected readonly context = inject(RefereeContext);
  private readonly router = inject(Router);

  /** Signed in: whether the PIN was set (the view says it is set from then on). */
  private readonly signedInBySetting = signal<boolean | null>(null);
  /** No referee PIN is set (the first phone, or the organizer reset it): the phone sets one. */
  protected readonly setting = computed(
    () => this.signedInBySetting() ?? !this.context.view()?.isRefereePinSet,
  );
  protected readonly entry = new PinEntry(
    this.setting,
    { enter: 'referee.enterPin', choose: 'referee.choosePin' },
    async (pin, setting) => {
      await (setting ? this.context.setPin(pin) : this.context.signIn(pin));
      this.signedInBySetting.set(setting);
    },
    () => this.context.pinLockout('/referee/pin'),
  );

  /** "Continue to referee controls": the event control, or the screen the phone was signed out on. */
  protected home(): void {
    const screen = returnScreens.find((name) => name === this.then());
    void this.router.navigate(['/referee', this.context.event(), ...(screen ? [screen] : [])]);
  }
}
