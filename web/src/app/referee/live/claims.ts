import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommandId } from '../../core/api/command-id';
import { ClaimView, RuleView, TeamView } from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { formatClock } from '../../core/i18n/format';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { SlideToConfirm } from '../../shared/slide-to-confirm/slide-to-confirm';
import { RefereeContext } from '../referee-context';

/**
 * The objectives the teams reported, for the referee to decide (live match and certification screens): the oldest
 * one with a slide right to approve and a slide left to reject, the waiting ones below it ("Needs your decision · 1
 * of 3"), and the most recent decision with "Undo".
 */
@Component({
  selector: 'app-claims',
  imports: [SlideToConfirm, TranslatePipe],
  template: `
    @for (card of cards(); track card.claim.entryId) {
      <section class="claim" [style.border-color]="card.team.color">
        <div class="row">
          <span class="label" [style.color]="card.team.color">{{ card.label }}</span>
          <span class="num at">{{ card.at }}</span>
        </div>
        <div class="texts">
          <span class="title">{{ card.title }}</span>
          <span class="detail">{{ card.detail }}</span>
        </div>
        @if (error(); as error) {
          <span class="error" role="alert">{{ error }}</span>
        }
        <app-slide-to-confirm
          #approve
          class="approve"
          [label]="'claims.approve' | t"
          [color]="card.team.color"
          [tint]="card.tint"
          [disabled]="busy() === 'reject'"
          [busy]="busy() === 'approve'"
          (doneChange)="$event && decide(card.claim, true, approve)"
        />
        <app-slide-to-confirm
          #reject
          class="reject"
          direction="left"
          [label]="'claims.reject' | t"
          color="var(--pink)"
          tint="rgba(255, 143, 163, 0.18)"
          [disabled]="busy() === 'approve'"
          [busy]="busy() === 'reject'"
          (doneChange)="$event && decide(card.claim, false, reject)"
        />
        @if (waiting().length) {
          <div class="waiting">
            <span class="label">{{ 'claims.waiting' | t }}</span>
            @for (row of waiting(); track row.id) {
              <div class="waiting-row">
                <span class="dot" [style.background]="row.color"></span>
                <span class="waiting-title">{{ row.title }}</span>
                <span class="num waiting-at">{{ row.at }}</span>
              </div>
            }
          </div>
        }
      </section>
    }
    @if (last(); as last) {
      <div class="last" [class.approved]="last.approved">
        <span class="last-text"
          ><b>{{ last.verdict }}</b> · {{ last.team }} · {{ last.rule }}</span
        >
        <button type="button" [disabled]="context.isBusy('undo')" (click)="undo(last.id)">
          {{ 'claims.undo' | t }}
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    :host:empty {
      display: none;
    }
    .claim {
      padding: 16px;
      border-radius: 18px;
      border: 2px solid;
      background: var(--surface);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .at {
      flex: none;
      font-size: 13px;
      color: var(--text-3);
    }
    .texts {
      display: flex;
      flex-direction: column;
      gap: 4px;
      overflow-wrap: anywhere;
    }
    .title {
      font-size: 18px;
      font-weight: 600;
    }
    .detail {
      font-size: 14px;
      line-height: 1.4;
      color: var(--text-2);
    }
    .error {
      font-size: 14px;
      font-weight: 600;
      color: var(--red);
    }
    .waiting {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 12px;
      border-top: 1px solid var(--surface-2);
    }
    .waiting-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      color: var(--text-2);
    }
    .dot {
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    .waiting-title {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .waiting-at {
      flex: none;
      color: var(--text-4);
    }
    .last {
      padding: 10px 10px 10px 14px;
      border-radius: 14px;
      background: rgba(255, 143, 163, 0.1);
      color: var(--pink);
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .last.approved {
      background: rgba(61, 165, 255, 0.12);
      color: #7cc2ff;
    }
    .last-text {
      flex: 1;
      min-width: 0;
      font-size: 14px;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .last button {
      flex: none;
      height: 36px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: transparent;
      color: var(--text-2);
      font-size: 14px;
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Claims {
  protected readonly context = inject(RefereeContext);
  private readonly i18n = inject(I18n);

  // Shown in the referee's view while a match is the current one
  private readonly view = computed(() => this.context.referee()!);
  private readonly claims = computed(() => this.view().referee!.claims);
  /** The decision being sent. */
  protected readonly busy = signal<'approve' | 'reject' | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly commandId = new CommandId();

  /** The oldest claim (as a list of one, so its sliders start over for the next claim). */
  protected readonly cards = computed(() => {
    const claims = this.claims();
    if (!claims.length) return [];
    const claim = claims[0];
    const team = this.team(claim.teamId);
    const rule = this.rule(claim.ruleId);
    return [
      {
        claim,
        team,
        tint: withAlpha(team.color, 0.2),
        label:
          claims.length > 1
            ? this.i18n.t('claims.queue', { count: claims.length })
            : this.i18n.t('claims.title'),
        at: this.i18n.t('claims.at', { time: formatClock(claim.matchSeconds) }),
        title: this.i18n.t('claims.reports', { team: team.name, rule: rule.name }),
        detail: this.i18n.t('claims.detail', {
          points: this.i18n.signed(rule.points),
          note: this.note(team, rule),
        }),
      },
    ];
  });
  protected readonly waiting = computed(() =>
    this.claims()
      .slice(1)
      .map((claim) => {
        const team = this.team(claim.teamId);
        return {
          id: claim.entryId,
          color: team.color,
          title: this.i18n.t('claims.waitingRow', {
            team: team.name,
            rule: this.rule(claim.ruleId).name,
          }),
          at: formatClock(claim.matchSeconds),
        };
      }),
  );
  /** The most recent decision, which can be undone. */
  protected readonly last = computed(() => {
    const decision = this.view().referee!.lastDecision;
    if (!decision) return null;
    const approved = decision.status === 'approved';
    return {
      id: decision.entryId,
      approved,
      verdict: this.i18n.t(approved ? 'claims.approved' : 'claims.rejected'),
      team: this.team(decision.teamId).name,
      rule: this.rule(decision.ruleId).name,
    };
  });

  /** A slide completed: approves or rejects the claim; on failure the slider comes back with the reason. */
  protected async decide(
    claim: ClaimView,
    approve: boolean,
    slider: SlideToConfirm,
  ): Promise<void> {
    this.busy.set(approve ? 'approve' : 'reject');
    this.error.set(null);
    try {
      await this.context.send(this.commandId, 'PUT', `/claims/${claim.entryId}`, { approve });
    } catch (error) {
      this.error.set(this.i18n.error(error));
      slider.reset();
    } finally {
      this.busy.set(null);
    }
  }

  /** "Undo": the claim waits for a decision again. */
  protected undo(entryId: string): void {
    void this.context.tap('undo', 'DELETE', `/claims/${entryId}`);
  }

  /** What deciding the claim means beyond its points. */
  private note(team: TeamView, rule: RuleView): string {
    if (rule.type === 'finish') return this.i18n.t('claims.noteFinish', { team: team.name });
    if (rule.firstTeamBonus === null) return this.i18n.t('claims.noteObjective');
    const first = this.view().match!.teams.find((line) =>
      line.rules!.some((r) => r.ruleId === rule.id && r.isFirst),
    );
    return first
      ? this.i18n.t('claims.noteBonusTaken', { team: this.team(first.teamId).name })
      : this.i18n.t('claims.noteBonus', { bonus: this.i18n.signed(rule.firstTeamBonus) });
  }

  private team(id: string): TeamView {
    return this.view().teams.find((team) => team.id === id)!;
  }

  private rule(id: string): RuleView {
    return this.view().match!.game.rules.find((rule) => rule.id === id)!;
  }
}
