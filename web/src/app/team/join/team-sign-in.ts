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
import { Router } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import { TeamView } from '../../core/api/models';
import { formatClock } from '../../core/i18n/format';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { serverClock } from '../../core/live/server-clock';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { PinDots, PinKeypad, pinMinLength } from '../../shared/pin-keypad/pin-keypad';
import { TeamContext } from '../team-context';

/**
 * The PIN of a team picked on the team list: signing in, or setting a new PIN (twice) after the organizer reset it.
 * Signing in signs out the team's other phone.
 */
@Component({
  selector: 'app-team-sign-in',
  imports: [PhoneLayout, PinKeypad, PinDots, TranslatePipe],
  template: `
    <app-phone-layout>
      <header>
        <button type="button" class="back" [attr.aria-label]="'signIn.back' | t" (click)="home()">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"></path></svg>
        </button>
        @if (shown(); as team) {
          <div class="titles">
            <span class="sub">{{ (setting() ? 'signIn.setFor' : 'signIn.signInTo') | t }}</span>
            <h1 class="num">
              <span class="dot" [style.background]="team.color"></span>{{ team.name }}
            </h1>
          </div>
        }
      </header>
      @if (shown()) {
        @if (setting() && !done()) {
          <p class="intro">{{ 'signIn.resetIntro' | t }}</p>
        }
        <section class="entry">
          <span class="prompt">{{ prompt() | t }}</span>
          <app-pin-dots [length]="pin().length" [error]="!!error()" />
          <span class="message" [class.error]="!!error() || locked()" [class.ok]="done()" role="status">{{
            message()
          }}</span>
        </section>
        @if (!setting() && !done()) {
          <span class="forgot">{{ 'signIn.forgot' | t }}</span>
        }
      } @else if (context.view()) {
        <p class="intro">{{ 'signIn.gone' | t }}</p>
      }
      <!-- Projected as a whole: the blocks inside have several elements -->
      <ng-container ngProjectAs="[footer]">
        @if (shown(); as team) {
          @if (done()) {
            <button
              type="button"
              class="btn btn-primary submit"
              [style.background]="team.color"
              (click)="home()"
            >
              {{ 'signIn.continue' | t }}
            </button>
          } @else {
            <app-pin-keypad
              [pin]="pin()"
              (pinChange)="type($event)"
              [disabled]="busy() || locked()"
              (submitted)="submit()"
            />
            <button
              type="button"
              class="btn btn-primary submit"
              [style.background]="canSubmit() ? team.color : null"
              [disabled]="!canSubmit()"
              (click)="submit()"
            >
              {{ (busy() ? 'signIn.checking' : submitLabel()) | t }}
            </button>
          }
        } @else if (context.view()) {
          <button type="button" class="btn" (click)="home()">{{ 'signIn.toList' | t }}</button>
        }
      </ng-container>
    </app-phone-layout>
  `,
  styles: `
    header {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .back {
      flex: none;
      width: 44px;
      height: 44px;
      border: none;
      border-radius: 12px;
      background: transparent;
      color: var(--text-2);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .back svg {
      width: 22px;
      height: 22px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .titles {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-wrap: anywhere;
    }
    .sub {
      font-size: 13px;
      color: var(--text-3);
    }
    h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dot {
      flex: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
    }
    .intro {
      margin: 0;
      padding: 14px 16px;
      border-radius: 16px;
      background: var(--surface);
      font-size: 14px;
      line-height: 1.5;
      color: var(--text-2);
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
    .forgot {
      font-size: 13px;
      color: var(--text-3);
      text-align: center;
    }
    .submit {
      height: 54px;
      font-size: 17px;
      color: var(--bg);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamSignIn {
  /** The team's id, from the address. */
  readonly team = input.required<string>();

  protected readonly context = inject(TeamContext);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly now = serverClock();

  protected readonly pin = signal('');
  /** Setting a PIN: the first entry, while it is entered again. */
  private readonly first = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** Too many wrong PINs: when the server takes the next one (ms, server clock). */
  private readonly lockedUntil = signal<number | null>(null);
  /** The seconds of the lockout left, counting down; null when the PIN can be entered. */
  private readonly lockLeft = computed(() => {
    const left = Math.ceil(((this.lockedUntil() ?? 0) - this.now()) / 1000);
    return left > 0 ? left : null;
  });
  protected readonly locked = computed(() => this.lockLeft() !== null);
  /** Signed in: the team as it was picked (the phone follows the team's view from now on). */
  private readonly signedIn = signal<TeamView | null>(null);
  protected readonly done = computed(() => this.signedIn() !== null);

  private readonly picked = computed(
    () => this.context.view()?.teams.find((team) => team.id === this.team()) ?? null,
  );
  protected readonly shown = computed(() => this.signedIn() ?? this.picked());
  /** The organizer reset the PIN: the phone sets a new one. */
  protected readonly setting = computed(() => !this.shown()?.isPinSet);
  protected readonly canSubmit = computed(
    () => !this.busy() && !this.locked() && this.pin().length >= pinMinLength,
  );

  protected readonly prompt = computed(() => {
    if (!this.setting()) return 'signIn.enterPin';
    return this.first() === null ? 'signIn.choosePin' : 'signIn.againPin';
  });
  protected readonly submitLabel = computed(() => {
    if (!this.setting()) return 'signIn.signIn';
    return this.first() === null ? 'signIn.next' : 'signIn.setPin';
  });
  protected readonly message = computed(() => {
    if (this.done()) return this.i18n.t(this.setting() ? 'signIn.pinSet' : 'signIn.signedIn');
    const lockLeft = this.lockLeft();
    if (lockLeft !== null) return this.i18n.t('errors.pin.locked', { time: formatClock(lockLeft) });
    if (this.error()) return this.error();
    return this.setting()
      ? this.i18n.t('signIn.step', { step: this.first() === null ? 1 : 2 })
      : '';
  });

  constructor() {
    // The PIN was reset (or set on another phone) meanwhile: the entry starts over in the other mode
    effect(() => {
      this.setting();
      untracked(() => {
        this.first.set(null);
        this.pin.set('');
      });
    });
  }

  protected type(pin: string): void {
    this.pin.set(pin);
    this.error.set(null);
  }

  protected async submit(): Promise<void> {
    // A second tap before the button shows it is busy
    if (!this.canSubmit()) return;
    // The keypad is only shown with the team picked
    const team = this.picked()!;
    const pin = this.pin();
    if (this.setting() && this.first() === null) {
      this.first.set(pin);
      this.pin.set('');
      return;
    }
    if (this.setting() && pin !== this.first()) {
      this.startOver(this.i18n.t('signIn.mismatch'));
      return;
    }
    this.busy.set(true);
    try {
      await (this.setting() ? this.context.setPin(team, pin) : this.context.signIn(team, pin));
      this.signedIn.set(team);
    } catch (error) {
      const message = this.i18n.error(error);
      // Without a connection the entry stays, to try again; a refused PIN is entered again, after a lockout once
      // it is over (the keypad waits, counting down)
      if (error instanceof ApiError && error.isOffline) this.error.set(message);
      else if (error instanceof ApiError && error.code === 'pin.locked') this.lockOut(error);
      else this.startOver(message);
    } finally {
      this.busy.set(false);
    }
  }

  protected home(): void {
    void this.router.navigate(['/team', this.context.event()]);
  }

  private startOver(message: string | null): void {
    this.first.set(null);
    this.pin.set('');
    this.error.set(message);
  }

  private lockOut(error: ApiError): void {
    // The server always says how long the lockout lasts
    this.lockedUntil.set(this.now() + error.problem!.retryAfterSeconds! * 1000);
    this.startOver(null);
  }
}
