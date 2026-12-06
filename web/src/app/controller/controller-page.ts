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
import { I18n } from '../core/i18n/i18n';
import { TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { SessionStore } from '../core/session/session-store';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { LanguageToggle } from '../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';

/**
 * The team and referee phones (`/team/:event`, `/referee/:event`). This first version follows the event live: in the
 * view of the phone's session when it has one, else in the public view; the team controller (M6) and the referee
 * controller (M7) replace it with their sign in and screens.
 */
@Component({
  selector: 'app-controller-page',
  imports: [PhoneLayout, LanguageToggle, ConnectionOverlay, TranslatePipe],
  providers: [LiveConnection],
  template: `
    <app-phone-layout>
      <header>
        <div class="top">
          <span class="sub"
            >{{ live.view()?.name ?? ('app.name' | t) }} · {{ roleWord() | t }}</span
          >
          <app-language-toggle />
        </div>
        <h1 class="num">{{ title() }}</h1>
        @if (signedIn()) {
          <span class="signed-in">{{ signedIn() }}</span>
        }
      </header>
      @if (live.view()) {
        <p class="card">{{ placeholder() | t }}</p>
      } @else {
        <p class="loading">{{ 'common.loading' | t }}</p>
      }
    </app-phone-layout>
    <app-connection-overlay [audience]="role()" [teamName]="teamName()" (signInAgain)="signOut()" />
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
    .signed-in {
      font-size: 14px;
      color: var(--green);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    p {
      margin: 0;
      font-size: 15px;
      line-height: 1.45;
      color: var(--text-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ControllerPage {
  /** The event id of the address. */
  readonly event = input.required<string>();
  /** From the route. */
  readonly role = input.required<'team' | 'referee'>();

  protected readonly live = inject(LiveConnection);
  private readonly sessions = inject(SessionStore);
  private readonly i18n = inject(I18n);
  /** Bumped when the stored session changes, so the token is read again. */
  private readonly signIns = signal(0);

  private readonly token = computed(() => {
    this.signIns();
    return this.sessions.token(this.role(), this.event());
  });

  protected readonly roleWord = computed(() =>
    this.role() === 'team' ? 'team.word' : 'referee.word',
  );
  protected readonly team = computed(() => {
    const view = this.live.view();
    return view?.teams.find((team) => team.id === view.teamId) ?? null;
  });
  /** The team signed in on this phone: from its view, or as it was last seen (the session may end before a view). */
  protected readonly teamName = computed(() => {
    this.signIns();
    return this.team()?.name ?? this.sessions.teamName(this.event()) ?? '';
  });
  protected readonly title = computed(() => this.team()?.name ?? this.live.view()?.name ?? '');
  /** The session the phone follows the event with, null in the public view. */
  protected readonly signedIn = computed(() => {
    const role = this.live.view()?.role;
    // A team view always has its own team
    if (role === 'team') return this.i18n.t('team.signedIn', { team: this.team()!.name });
    return role === 'referee' ? this.i18n.t('referee.signedIn') : null;
  });
  protected readonly placeholder = computed(() =>
    this.role() === 'team' ? 'team.placeholder' : 'referee.placeholder',
  );

  constructor() {
    effect(() => {
      const [event, role, token] = [this.event(), this.role(), this.token()];
      untracked(() => this.live.start(event, token ? role : 'screen', token));
    });
    effect(() => {
      const name = this.team()?.name;
      if (name) this.sessions.saveTeamName(this.event(), name);
    });
  }

  /** "Sign in again": forgets the ended session, the phone follows the public view until it signs in. */
  protected signOut(): void {
    this.sessions.forget(this.role(), this.event());
    this.signIns.update((n) => n + 1);
  }
}
