import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CommandId } from '../../core/api/command-id';
import { RuleScoreView, RuleView, TeamView } from '../../core/api/models';
import { I18n, TranslationParams } from '../../core/i18n/i18n';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { StoredValue } from '../../core/storage/stored-value';
import { withStreak } from '../../shared/event-texts';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { SlideToConfirm } from '../../shared/slide-to-confirm/slide-to-confirm';
import { Claims } from '../live/claims';
import { MatchActions, overtimeMinutes, resumeMinutes } from '../match-actions';
import { RefereeContext } from '../referee-context';

/** Team → counted rule → the referee's correction of the team's count. */
type Adjustments = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** The corrections as the phone keeps them while the referee certifies (`gameboard.referee.certify.{event}`). */
interface CertifyDraft {
  /** The match they are for: a draft of an earlier match is not used. */
  readonly itemId: string | null;
  readonly adjustments: Adjustments;
}

const emptyDraft: CertifyDraft = { itemId: null, adjustments: {} };

/** The counted points of a rule with a count: within 0 and the rule's limit. */
function counted(rule: RuleView, count: number): number {
  const atLeastZero = Math.max(0, count);
  return rule.limit === null ? atLeastZero : Math.min(atLeastZero, rule.limit);
}

/**
 * The certification of the match which ended: per team tabs with the reported counts and the referee's corrections
 * (kept on the phone until certified, so a reload loses nothing), the objectives (reports still waiting are decided
 * here), the result line, and the slide to certify. "Resume match" (with time when it ran out, as overtime on a
 * tie) and "Abandon match…" are here too.
 */
@Component({
  selector: 'app-referee-certify',
  imports: [PhoneLayout, Claims, SlideToConfirm, TranslatePipe, NumberPipe],
  templateUrl: './referee-certify.html',
  styleUrls: ['../referee-screen.css', './referee-certify.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereeCertify {
  protected readonly context = inject(RefereeContext);
  protected readonly actions = inject(MatchActions);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly commandId = new CommandId();

  protected readonly view = this.context.referee;
  protected readonly match = computed(() => this.view()?.match ?? null);
  // Only read once the referee view is there (the form and the outcome)
  protected readonly teams = computed(() => this.view()!.teams);
  /** What the screen shows: the form while the match waits for certification, its outcome once it is done. */
  protected readonly state = computed(() => {
    const status = this.match()?.status;
    if (!this.view()) return 'loading';
    if (status === 'ended') return 'form';
    return status === 'certified' || status === 'abandoned' ? 'closed' : 'nothing';
  });

  private readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(
    () => this.teams().find((team) => team.id === this.selectedId()) ?? this.teams()[0],
  );
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** "Resume match" after the time ran out: the amounts of time to add are shown. */
  protected readonly choosingTime = signal(false);

  private readonly draft = new StoredValue<CertifyDraft>(
    () => `gameboard.referee.certify.${this.context.event()}`,
    emptyDraft,
  );
  protected readonly adjustments = computed<Adjustments>(() => {
    const draft = this.draft.value();
    return draft.itemId === this.match()?.itemId ? draft.adjustments : {};
  });

  protected readonly subtitle = computed(() => {
    const match = this.match()!;
    return this.t('certify.ended', {
      number: match.number,
      time: this.i18n.timeOfDay(match.endedAt!),
    });
  });

  /**
   * The counted rules of the selected team: the reported count, the correction and what counts. A streak is not
   * corrected itself: it follows the corrections of its action (`automatic`), which the server worked out.
   */
  protected readonly actionRows = computed(() => {
    const team = this.selected();
    const lines = this.lines(team);
    const changes = this.adjustments()[team.id] ?? {};
    return this.match()!
      .game.rules.filter((rule) => !this.isObjective(rule))
      .map((rule) => {
        const reported = lines.get(rule.id)!.reported;
        const final = this.finalCount(rule, lines, changes);
        const adjustment = final - reported;
        const points = this.i18n.signed(rule.points);
        const automatic = rule.type === 'streak';
        return {
          rule,
          final,
          automatic,
          adjustment: adjustment ? this.i18n.signed(adjustment) : null,
          sub: withStreak(
            automatic
              ? this.t('certify.streakLine', { count: reported, points })
              : rule.limit === null
                ? this.t('certify.reportedLine', { count: reported, points })
                : this.t('certify.reportedLineMax', { count: reported, points, limit: rule.limit }),
            rule,
            this.i18n,
          ),
          canDecrease: final > 0,
          canIncrease: rule.limit === null || final < rule.limit,
        };
      });
  });

  /** The objectives of the selected team, with the first team bonus below the one which has it. */
  protected readonly objectiveRows = computed(() => {
    const team = this.selected();
    const lines = this.lines(team);
    const rows: { label: string; status: string; kind: string }[] = [];
    for (const rule of this.match()!.game.rules.filter((r) => this.isObjective(r))) {
      const line = lines.get(rule.id)!;
      rows.push({
        label: rule.name,
        status: this.t(`certify.objective.${line.claim ?? 'none'}`),
        kind: line.claim ?? 'none',
      });
      if (line.isFirst) {
        rows.push({
          label: this.t('match.firstTeam', { rule: rule.name }),
          status: this.t('certify.bonus', { points: this.i18n.signed(line.bonus) }),
          kind: 'bonus',
        });
      } else if (rule.firstTeamBonus !== null) {
        const first = this.firstTeam(rule.id);
        if (first) {
          rows.push({
            label: this.t('match.firstTeam', { rule: rule.name }),
            status: this.t('certify.wasFirst', { team: first.name }),
            kind: 'none',
          });
        }
      }
    }
    return rows;
  });

  protected readonly reportedTotal = computed(
    () => this.match()!.teams.find((t) => t.teamId === this.selected().id)!.total,
  );
  protected readonly certifiedTotals = computed(() =>
    this.teams().map((team) => this.certifiedTotal(team)),
  );
  protected readonly selectedTotal = computed(
    () => this.certifiedTotals()[this.teams().indexOf(this.selected())],
  );
  protected readonly result = computed(() => {
    const totals = this.certifiedTotals();
    const best = Math.max(...totals);
    const draw = totals.filter((total) => total === best).length > 1;
    const winner = this.teams()[totals.indexOf(best)];
    return {
      draw,
      color: draw ? 'var(--yellow)' : winner.color,
      text: draw ? this.t('certify.draw') : this.t('certify.wins', { team: winner.name }),
    };
  });
  protected readonly pendingClaims = computed(() => this.view()!.referee!.claims.length > 0);
  protected readonly note = computed(() =>
    this.t(
      this.view()!.agenda.find((item) => item.status === 'next')?.kind === 'break'
        ? 'certify.noteBreak'
        : 'certify.note',
    ),
  );
  protected readonly timedOut = computed(() => this.actions.timedOut(this.match()!));
  protected readonly timeOptions = computed(() =>
    this.match()!.isTiePending ? overtimeMinutes : resumeMinutes,
  );

  /** The outcome once certified or abandoned. */
  protected readonly closed = computed(() => {
    const match = this.match()!;
    const result = this.view()!.agenda.find((item) => item.id === match.itemId)!.result!;
    if (result.isAbandoned) {
      return {
        abandoned: true,
        title: this.t('certify.closedAbandoned', { number: match.number }),
        text: this.t('certify.abandonedText'),
      };
    }
    const winner = this.teams().find((team) => team.id === result.winners[0])!;
    return {
      abandoned: false,
      title: result.isDraw
        ? this.t('certify.closedDraw')
        : this.t('certify.closedWins', { team: winner.name }),
      text: this.t(
        this.view()!.phase === 'break' ? 'certify.closedTextBreak' : 'certify.closedText',
      ),
    };
  });

  protected select(team: TeamView): void {
    this.selectedId.set(team.id);
  }

  /** − / + on a counted rule of the selected team. */
  protected adjust(rule: RuleView, delta: number): void {
    const team = this.selected().id;
    const current = this.adjustments();
    const value = (current[team]?.[rule.id] ?? 0) + delta;
    this.draft.set({
      itemId: this.match()!.itemId,
      adjustments: { ...current, [team]: { ...current[team], [rule.id]: value } },
    });
  }

  /** "Resume match": at once, or after picking the time to add when the time ran out. */
  protected async resume(): Promise<void> {
    if (this.timedOut()) {
      this.choosingTime.set(!this.choosingTime());
      return;
    }
    if (await this.actions.resume()) this.home();
  }

  protected async addTime(minutes: number): Promise<void> {
    if (await this.actions.addTime(this.match()!, minutes)) this.home();
  }

  /** The certify slide completed. */
  protected async certify(slider: SlideToConfirm): Promise<void> {
    const adjustments: Record<string, Record<string, number>> = {};
    for (const [team, rules] of Object.entries(this.adjustments())) {
      const changed = Object.entries(rules).filter(([, value]) => value !== 0);
      if (changed.length) adjustments[team] = Object.fromEntries(changed);
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.context.send(this.commandId, 'POST', '/match/certify', { adjustments });
      this.draft.set(emptyDraft);
    } catch (error) {
      this.error.set(this.i18n.error(error));
      slider.reset();
    } finally {
      this.busy.set(false);
    }
  }

  protected home(): void {
    void this.router.navigate(['/referee', this.context.event()]);
  }

  private certifiedTotal(team: TeamView): number {
    const lines = this.lines(team);
    const changes = this.adjustments()[team.id] ?? {};
    return this.match()!.game.rules.reduce((sum, rule) => {
      if (this.isObjective(rule)) return sum + lines.get(rule.id)!.points;
      return sum + counted(rule, this.finalCount(rule, lines, changes)) * rule.points;
    }, 0);
  }

  /**
   * The count of a counted rule once certified: the team's count with the referee's correction, or for a streak the
   * streaks left after the correction of its action (each one it takes off takes off the latest action logged).
   */
  private finalCount(
    rule: RuleView,
    lines: Map<string, RuleScoreView>,
    changes: Readonly<Record<string, number>>,
  ): number {
    if (rule.type !== 'streak') return lines.get(rule.id)!.reported + (changes[rule.id] ?? 0);
    // The correction of the action cannot take off more than the team logged: the counts go that far
    const takenOff = Math.max(0, -(changes[rule.streak!.actionId] ?? 0));
    return lines.get(rule.id)!.streakCounts![takenOff];
  }

  private lines(team: TeamView): Map<string, RuleScoreView> {
    const line = this.match()!.teams.find((t) => t.teamId === team.id)!;
    return new Map(line.rules!.map((rule) => [rule.ruleId, rule]));
  }

  private firstTeam(ruleId: string): TeamView | undefined {
    const line = this.match()!.teams.find((t) =>
      t.rules!.some((r) => r.ruleId === ruleId && r.isFirst),
    );
    return line && this.teams().find((team) => team.id === line.teamId);
  }

  private isObjective(rule: RuleView): boolean {
    return rule.type === 'objective' || rule.type === 'finish';
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}
