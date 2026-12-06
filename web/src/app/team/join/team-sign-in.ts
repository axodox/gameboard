import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TeamView } from '../../core/api/models';
import { TranslatePipe } from '../../core/i18n/pipes';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { PinEntry } from '../../shared/pin-keypad/pin-entry';
import { PinDots, PinKeypad } from '../../shared/pin-keypad/pin-keypad';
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
        @if (setting() && !entry.done()) {
          <p class="intro">{{ 'signIn.resetIntro' | t }}</p>
        }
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
        @if (!setting() && !entry.done()) {
          <span class="forgot">{{ 'signIn.forgot' | t }}</span>
        }
      } @else if (context.view()) {
        <p class="intro">{{ 'signIn.gone' | t }}</p>
      }
      <!-- Projected as a whole: the blocks inside have several elements -->
      <ng-container ngProjectAs="[footer]">
        @if (shown(); as team) {
          @if (entry.done()) {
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
              [pin]="entry.pin()"
              (pinChange)="entry.type($event)"
              [disabled]="entry.busy() || entry.locked()"
              (submitted)="entry.submit()"
            />
            <button
              type="button"
              class="btn btn-primary submit"
              [style.background]="entry.canSubmit() ? team.color : null"
              [disabled]="!entry.canSubmit()"
              (click)="entry.submit()"
            >
              {{ entry.submitLabel() | t }}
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
  private readonly router = inject(Router);

  /** Signed in: the team as it was picked (the phone follows the team's view from now on). */
  private readonly signedIn = signal<TeamView | null>(null);
  private readonly picked = computed(
    () => this.context.view()?.teams.find((team) => team.id === this.team()) ?? null,
  );
  protected readonly shown = computed(() => this.signedIn() ?? this.picked());
  /** The organizer reset the PIN: the phone sets a new one. */
  protected readonly setting = computed(() => !this.shown()?.isPinSet);
  protected readonly entry = new PinEntry(
    this.setting,
    { enter: 'signIn.enterPin', choose: 'signIn.choosePin' },
    async (pin, setting) => {
      // The keypad is only shown with the team picked
      const team = this.picked()!;
      await (setting ? this.context.setPin(team, pin) : this.context.signIn(team, pin));
      this.signedIn.set(team);
    },
    () => this.context.pinLockout(`/teams/${this.team()}/pin`),
  );

  protected home(): void {
    void this.router.navigate(['/team', this.context.event()]);
  }
}
