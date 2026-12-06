import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiClient } from '../core/api/api-client';
import { EventSummary } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';
import { NumberPipe, TimeOfDayPipe, TranslatePipe } from '../core/i18n/pipes';
import { TranslationKey } from '../core/i18n/translations/en';
import { LanguageToggle } from '../shared/language-toggle/language-toggle';

/**
 * The games and events page (`/admin`). This first version lists the events with the links of their screens and
 * phones; the games and events page of M10 (library, editors, unlocking) replaces it.
 */
@Component({
  selector: 'app-admin-page',
  imports: [RouterLink, LanguageToggle, TranslatePipe, NumberPipe, TimeOfDayPipe],
  template: `
    <header>
      <div>
        <span class="label">{{ 'app.name' | t }}</span>
        <h1 class="num">{{ 'admin.title' | t }}</h1>
      </div>
      <app-language-toggle />
    </header>
    <p class="note">{{ 'admin.placeholder' | t }}</p>
    <h2 class="label">{{ 'admin.events' | t }}</h2>
    @if (error(); as error) {
      <div class="card error" role="alert">
        <span>{{ error }}</span>
        <button type="button" class="btn" (click)="load()">{{ 'common.tryAgain' | t }}</button>
      </div>
    } @else if (events(); as events) {
      <div class="events">
        @for (event of events; track event.id) {
          <article class="card" [class.removed]="!event.isActive">
            <div class="title">
              <h3 class="num">{{ event.name }}</h3>
              <span class="phase">{{ phaseKey(event) | t }}</span>
            </div>
            <span class="meta num">
              {{ event.plannedStart | timeOfDay }}
              @if (!event.isActive) {
                · {{ 'admin.removed' | t }}
              }
            </span>
            <div class="teams">
              @for (team of event.teams; track team.id) {
                <span class="team">
                  <span class="dot" [style.background]="team.color"></span>
                  <span class="name">{{ team.name }}</span>
                  @if (team.total !== null) {
                    <b class="num">{{ team.total | num }}</b>
                  }
                </span>
              }
            </div>
            <div class="links">
              <a class="btn btn-primary" [routerLink]="['/screen', event.id]">{{
                'admin.openScoreboard' | t
              }}</a>
              <a class="btn" [routerLink]="['/team', event.id]">{{ 'admin.teamLink' | t }}</a>
              <a class="btn" [routerLink]="['/referee', event.id]">{{ 'admin.refereeLink' | t }}</a>
            </div>
          </article>
        } @empty {
          <p class="note">{{ 'admin.noEvents' | t }}</p>
        }
      </div>
    } @else {
      <p class="note">{{ 'common.loading' | t }}</p>
    }
    <a class="kit" routerLink="/kit">{{ 'admin.kit' | t }}</a>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-width: 1200px;
      margin: 0 auto;
      padding: 32px 24px;
    }
    header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
    }
    h1 {
      margin: 4px 0 0;
      font-size: 32px;
      font-weight: 700;
    }
    h2 {
      margin: 16px 0 0;
    }
    .note {
      margin: 0;
      font-size: 15px;
      line-height: 1.45;
      color: var(--text-3);
    }
    .events {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
      gap: 16px;
    }
    .removed {
      opacity: 0.55;
    }
    .title {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    h3 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
    }
    .phase,
    .meta {
      font-size: 13px;
      color: var(--text-3);
    }
    .teams {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      font-size: 14px;
      color: var(--text-2);
    }
    .team {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    /* Names of up to 40 characters without a space break anywhere rather than run off the card */
    .name,
    h3 {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .links .btn {
      height: 40px;
      font-size: 14px;
    }
    .error {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      color: var(--red);
    }
    .kit {
      margin-top: 16px;
      font-size: 14px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPage {
  private readonly api = inject(ApiClient);
  private readonly i18n = inject(I18n);

  protected readonly events = signal<EventSummary[] | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.error.set(null);
    try {
      this.events.set(await this.api.get<EventSummary[]>('/api/admin/events'));
    } catch (error) {
      this.error.set(this.i18n.error(error));
    }
  }

  protected phaseKey(event: EventSummary): TranslationKey {
    return `phase.${event.phase}` as const;
  }
}
