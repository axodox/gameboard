import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { TranslationKey } from '../core/i18n/translations/en';
import { TimeOfDayPipe, TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { HudStage } from '../shared/hud-stage/hud-stage';

/**
 * The big screen of an event (`/screen/:event`), following the event live in the screen view. This first version
 * shows the event, its teams and agenda on the scaled HUD stage; the event start, scoreboard, break, match end and
 * results screens replace it (see plan.md, M8).
 */
@Component({
  selector: 'app-screen-page',
  imports: [HudStage, ConnectionOverlay, TranslatePipe, TimeOfDayPipe],
  providers: [LiveConnection],
  template: `
    <app-hud-stage [style.background]="background()">
      @if (live.view(); as view) {
        <div class="page">
          <header>
            <span class="label">{{ 'app.name' | t }}</span>
            <h1 class="num">{{ view.name }}</h1>
            @if (view.description) {
              <p>{{ view.description }}</p>
            }
          </header>
          <main>
            <section class="teams">
              <span class="label">{{ 'screen.teams' | t }}</span>
              @for (team of view.teams; track team.id) {
                <div class="glass team">
                  <div class="team-head">
                    <span
                      class="dot"
                      [style.background]="team.color"
                      [style.box-shadow]="'0 0 1rem ' + team.color"
                    ></span>
                    <h2 class="num">{{ team.name }}</h2>
                    <span class="count">{{
                      'screen.members' | t: { count: team.members.length }
                    }}</span>
                  </div>
                  <div class="members">
                    @for (member of team.members; track member.id) {
                      <div class="member" [class.off]="!member.isActive">
                        <span class="avatar num" [style.border-color]="team.color">{{
                          member.name.charAt(0)
                        }}</span>
                        <span class="name">{{ member.name }}</span>
                      </div>
                    }
                  </div>
                </div>
              } @empty {
                <p class="glass empty">{{ 'screen.noTeams' | t }}</p>
              }
            </section>
            <section class="glass agenda">
              <span class="label">{{ 'screen.agenda' | t }}</span>
              @for (item of view.agenda; track item.id) {
                <div
                  class="item"
                  [class.done]="item.status === 'done' || item.status === 'excluded'"
                >
                  <span class="time num">{{ item.start | timeOfDay }}</span>
                  <span class="title">
                    @if (item.kind === 'match') {
                      {{ 'screen.match' | t: { number: item.number } }} · {{ item.game!.name }}
                    } @else {
                      {{ 'screen.break' | t }}
                    }
                  </span>
                </div>
              }
            </section>
          </main>
          <footer>{{ phase() | t }}</footer>
        </div>
      }
    </app-hud-stage>
    <app-connection-overlay audience="screen" />
  `,
  styles: `
    .page {
      flex: 1;
      min-height: 0;
      padding: 3rem 4rem;
      display: flex;
      flex-direction: column;
      gap: 2.25rem;
    }
    .label {
      font-size: 0.875rem;
    }
    header {
      display: flex;
      flex-direction: column;
      gap: 0.625rem;
    }
    h1 {
      margin: 0;
      font-size: 4.5rem;
      font-weight: 700;
      line-height: 1;
    }
    header p {
      margin: 0;
      max-width: 68.75rem;
      font-size: 1.5rem;
      line-height: 1.4;
      color: var(--text-2);
    }
    main {
      flex: 1;
      min-height: 0;
      display: flex;
      gap: 2.5rem;
    }
    .glass {
      border-radius: 1.5rem;
      background: rgba(17, 21, 29, 0.55);
      backdrop-filter: blur(1.125rem);
    }
    .teams {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
    }
    .team {
      padding: 1.5rem 1.75rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .team-head {
      display: flex;
      align-items: center;
      gap: 0.875rem;
    }
    .dot {
      width: 1.25rem;
      height: 1.25rem;
      border-radius: 50%;
    }
    h2 {
      flex: 1;
      margin: 0;
      font-size: 2.25rem;
      font-weight: 700;
    }
    .count {
      font-size: 1.125rem;
      color: var(--text-3);
    }
    .members {
      display: flex;
      flex-wrap: wrap;
      gap: 1.25rem;
    }
    .member {
      width: 6rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }
    .member.off {
      opacity: 0.4;
    }
    .avatar {
      width: 4.75rem;
      height: 4.75rem;
      border-radius: 50%;
      border: 0.1875rem solid;
      background: var(--surface-2);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.625rem;
      font-weight: 700;
    }
    .name {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 1.0625rem;
      font-weight: 500;
    }
    .empty {
      margin: 0;
      padding: 1.5rem 1.75rem;
      font-size: 1.375rem;
      color: var(--text-2);
    }
    .agenda {
      width: 27.5rem;
      padding: 1.75rem;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }
    .item {
      display: flex;
      align-items: center;
      gap: 1rem;
      min-height: 3.375rem;
      border-bottom: 1px solid rgba(58, 67, 87, 0.5);
    }
    .item.done {
      color: var(--text-4);
    }
    .time {
      width: 4.75rem;
      font-size: 1.625rem;
      font-weight: 700;
    }
    .title {
      flex: 1;
      min-width: 0;
      font-size: 1.1875rem;
    }
    footer {
      text-align: center;
      font-size: 1.375rem;
      color: var(--text-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenPage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly live = inject(LiveConnection);

  protected readonly phase = computed(() => `phase.${this.live.view()?.phase}` as TranslationKey);

  /** Each team's color from its side, fading out to the dark center (the effects renderer takes this over). */
  protected readonly background = computed(() => {
    const teams = this.live.view()?.teams ?? [];
    const left = teams[0]?.color ?? '#262D3B';
    const right = teams[1]?.color ?? '#262D3B';
    return (
      `radial-gradient(ellipse 45% 90% at 0% 60%, ${left}40, transparent 70%),` +
      `radial-gradient(ellipse 45% 90% at 100% 60%, ${right}40, transparent 70%), var(--bg)`
    );
  });

  constructor() {
    // A new event id (the same screen opened for another event) starts over
    effect(() => {
      const event = this.event();
      untracked(() => this.live.start(event, 'screen'));
    });
  }
}
