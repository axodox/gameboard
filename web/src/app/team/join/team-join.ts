import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { LanguageToggle } from '../../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { TeamContext } from '../team-context';

/**
 * "Which team are you?": the teams of the event (picking one asks for its PIN, or for a new one after a reset), and
 * "Create a new team" while registration is open and a slot is free. The list follows the event live.
 */
@Component({
  selector: 'app-team-join',
  imports: [PhoneLayout, LanguageToggle, RouterLink, TranslatePipe],
  template: `
    <app-phone-layout>
      <header>
        <div class="titles">
          <span class="sub">{{ context.view()?.name }}</span>
          <h1 class="num">{{ 'join.title' | t }}</h1>
        </div>
        <app-language-toggle />
      </header>
      @if (context.view(); as view) {
        <section>
          <span class="label">{{ 'join.registered' | t }}</span>
          @for (team of view.teams; track team.id) {
            <a class="team" [routerLink]="['sign-in', team.id]">
              <span
                class="dot"
                [style.background]="team.color"
                [style.box-shadow]="'0 0 12px ' + team.color"
              ></span>
              <span class="info">
                <span class="name num">{{ team.name }}</span>
                <span class="members">{{
                  'join.members' | t: { count: team.members.length }
                }}</span>
                @if (!team.isPinSet) {
                  <span class="reset">{{ 'join.pinReset' | t }}</span>
                }
              </span>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"></path></svg>
            </a>
          } @empty {
            <p class="box">{{ 'join.noTeams' | t }}</p>
          }
        </section>
        <section>
          <span class="label">{{ 'join.newTeam' | t }}</span>
          @if (!view.registrationOpen) {
            <p class="box">{{ 'join.closed' | t }}</p>
          } @else if (slotsLeft() === 0) {
            <p class="box">{{ 'join.full' | t }}</p>
          } @else {
            <a class="create" routerLink="new">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></svg>
              {{ 'join.create' | t }}
            </a>
            <span class="slots">{{
              'join.slots' | t: { count: slotsLeft(), total: view.maxTeams }
            }}</span>
          }
        </section>
        <p class="one-phone">{{ 'join.onePhone' | t }}</p>
      } @else {
        <p class="loading">{{ 'common.loading' | t }}</p>
      }
    </app-phone-layout>
  `,
  styles: `
    header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding-top: 12px;
    }
    .titles {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
      overflow-wrap: anywhere;
    }
    .sub,
    .members,
    .slots,
    .one-phone {
      font-size: 13px;
      color: var(--text-3);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .team {
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 72px;
      padding: 12px 16px;
      border-radius: 18px;
      border: 1px solid var(--surface-2);
      background: var(--surface);
      color: var(--text);
      text-decoration: none;
    }
    .dot {
      flex: none;
      width: 18px;
      height: 18px;
      border-radius: 50%;
    }
    .info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-wrap: anywhere;
    }
    .name {
      font-size: 19px;
      font-weight: 700;
    }
    .reset {
      font-size: 13px;
      font-weight: 600;
      color: var(--yellow);
    }
    svg {
      flex: none;
      width: 20px;
      height: 20px;
      fill: none;
      stroke: var(--text-3);
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .create {
      height: 56px;
      border-radius: 16px;
      border: 1px dashed var(--line);
      color: var(--text);
      font-size: 16px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-decoration: none;
    }
    .create svg {
      width: 18px;
      height: 18px;
      stroke: currentColor;
    }
    p {
      margin: 0;
      line-height: 1.45;
    }
    .box {
      padding: 14px 16px;
      border-radius: 16px;
      background: var(--surface);
      font-size: 14px;
      color: var(--text-3);
    }
    .one-phone {
      margin-top: auto;
    }
    .loading {
      color: var(--text-3);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamJoin {
  protected readonly context = inject(TeamContext);

  protected readonly slotsLeft = computed(() => {
    const view = this.context.view()!;
    return Math.max(0, view.maxTeams - view.teams.length);
  });
}
