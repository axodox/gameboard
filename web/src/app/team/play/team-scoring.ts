import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MemberView, RuleScoreView, RuleView } from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { ClockPipe, NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { newId } from '../../core/ids';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { StoredValue } from '../../core/storage/stored-value';
import { Clock } from '../../core/time/clock';
import { Avatar } from '../../shared/avatar/avatar';
import { withStreak } from '../../shared/event-texts';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { TeamContext } from '../team-context';
import { hasSavedOrder, inSavedOrder, mostUsedFirst } from './action-order';
import { ScoreQueue } from './score-queue';
import { WhoScored } from './who-scored';

/** Taps on the same objective closer than this (ms) are one tap. */
export const doubleTapMs = 700;

/** The rules counted with + and − (streaks are counted from them, objectives reported to the referee). */
const tappedTypes = new Set(['positive', 'negative']);

/** Whether the phone shows the rules' descriptions: a setting of the device, for every event and match. */
export const detailsKey = 'gameboard.team.details';

/**
 * The phone's own order of a game's actions (rule ids, see `action-order.ts`). Per game: the matches of a game have
 * copies of it with the same rule ids, so the order follows into the next match of the game, and another game keeps
 * its own.
 */
export function orderKey(gameId: string): string {
  return `gameboard.team.order.${gameId}`;
}

/** An action of the scoring screen: a rule counted with + and −, or a streak counted from one on its own. */
interface ActionRow {
  readonly rule: RuleView;
  readonly count: number;
  readonly limitReached: boolean;
  /** A streak: the server counts it from the log, it has no + and −. */
  readonly automatic: boolean;
}

/** An objective of the scoring screen: reported to the referee. */
interface ObjectiveRow {
  readonly rule: RuleView;
  readonly state: 'open' | 'reported' | 'approved' | 'rejected';
  readonly isFirst: boolean;
}

/**
 * The team phone during a match: the time left, the team's match and event scores against the other team, the hot
 * seat (who plays, who is next, who spies) or the free play note, and the team's report: + / − for the actions,
 * "Report reached" / "Cancel report" for the objectives. Taps count at once on the screen and are sent in order
 * (`ScoreQueue`); during a break in the match scoring is locked.
 *
 * The list has two tools, both kept on the device: "Details" shows the rules' descriptions under their rows, and "Most
 * used first" sorts the actions by this match's counts once, into the phone's own order of the game, which stays
 * (also after a reload and in the game's next match) until it is sorted again or set back to the game's order. Rows
 * never move by themselves, so a finger finds them where they were. The streaks (no buttons) always come last.
 */
@Component({
  selector: 'app-team-scoring',
  imports: [
    NgTemplateOutlet,
    PhoneLayout,
    RouterLink,
    Avatar,
    WhoScored,
    TranslatePipe,
    NumberPipe,
    ClockPipe,
  ],
  host: { '[style.--accent]': 'team().color', '[style.--glow]': 'glow()' },
  templateUrl: './team-scoring.html',
  styleUrl: './team-scoring.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamScoring {
  protected readonly context = inject(TeamContext);
  protected readonly queue = inject(ScoreQueue);
  private readonly i18n = inject(I18n);
  private readonly clock = inject(Clock);
  private readonly now = serverClock();

  /** The rule whose "Who scored?" sheet is open. */
  protected readonly picking = signal<RuleView | null>(null);
  /** "Last: Coins collected → Anna". */
  protected readonly last = signal<string | null>(null);
  /** When each objective was last reported or cancelled (device time, ms). */
  private readonly reportedAt = new Map<string, number>();

  // The screen is only shown in the team's view of a running (or paused) match
  protected readonly view = computed(() => this.context.view()!);
  protected readonly team = computed(() => this.context.team()!);
  protected readonly match = computed(() => this.view().match!);
  private readonly mine = computed(() => this.match().teams.find((t) => t.teamId === this.team().id)!);
  // A match needs two teams, and teams cannot leave once the first match started: the other team is there
  protected readonly rival = computed(() => this.context.others()[0]);
  private readonly rivalMatch = computed(
    () => this.match().teams.find((t) => t.teamId === this.rival().id)!,
  );
  protected readonly glow = computed(() => withAlpha(this.team().color, 0.2));
  protected readonly game = computed(() => this.match().game);
  protected readonly hotSeat = computed(() => this.game().hotSeatSeconds > 0);
  /** How a game without hot seat is played: "Free play" (with spies) or "Teams play together". */
  protected readonly freePlayLabel = computed<TranslationKey>(() =>
    this.game().spySwapSeconds > 0 ? 'mode.freePlay' : 'mode.together',
  );
  /** "+" opens "Who scored?" (without hot seat): the game has an action counted per member. */
  protected readonly picksWhoScored = computed(() =>
    this.game().rules.some((rule) => rule.isPerMember && tappedTypes.has(rule.type)),
  );
  protected readonly locked = computed(() => this.view().phase !== 'matchRunning');

  /**
   * Match and event scores, each with the difference to the other team ("±0" when equal, as a plain 0 next to the
   * score would read as a second score). The taps the server has not shown yet count in, as on their rows (a streak
   * they would form counts once the server shows it).
   */
  protected readonly scores = computed(() => {
    const counted = this.game().rules.filter((rule) => tappedTypes.has(rule.type));
    const waiting = this.queue.points(this.match().itemId, counted);
    const match = this.mine().total + waiting;
    const event = this.team().total! + waiting;
    return {
      match,
      event,
      matchDelta: match - this.rivalMatch().total,
      eventDelta: event - this.rival().total!,
    };
  });

  protected readonly timeLeft = computed(() => {
    const match = this.match();
    const elapsed =
      match.status === 'running' ? (this.now() - Date.parse(this.view().serverTime)) / 1000 : 0;
    return match.timeLeftSeconds - elapsed;
  });
  /** A break during the match: its end. */
  protected readonly pauseLeft = computed(() => {
    const pause = this.match().pause;
    return pause ? secondsUntil(pause.endAt, this.now()) : null;
  });

  /**
   * The match time until a moment of the match (a hot seat round's end, a spy swap): a break in the match holds it,
   * like the match clock. The server gives the moment as a wall clock time, which a break pushes back by its length.
   */
  private matchSecondsUntil(at: string): number {
    const held = Math.max(0, this.pauseLeft() ?? 0);
    return Math.max(0, secondsUntil(at, this.now()) - held);
  }

  private readonly members = computed(() => new Map(this.team().members.map((m) => [m.id, m])));
  private memberWith(test: (role: { role: string; next: string }) => boolean): MemberView | null {
    const found = this.mine().members.find(test);
    return found ? this.members().get(found.memberId)! : null;
  }
  protected readonly player = computed(() =>
    this.memberWith((m) => m.role === 'playing' || m.role === 'playerAndSpy'),
  );
  protected readonly soloPlayer = computed(() => this.mine().members.some((m) => m.role === 'playerAndSpy'));
  protected readonly nextPlayer = computed(() => this.memberWith((m) => m.next === 'player'));
  protected readonly spy = computed(() => this.memberWith((m) => m.role === 'spying'));
  protected readonly round = computed(() => {
    const round = this.match().round;
    if (!round?.endsAt) return null;
    const left = this.matchSecondsUntil(round.endsAt);
    return { number: round.number, left, progress: 1 - left / round.seconds };
  });
  protected readonly spySwapIn = computed(() => {
    const at = this.mine().spySwapAt;
    return at ? this.matchSecondsUntil(at) : null;
  });
  /** The active members, for "Who scored?". */
  protected readonly activeMembers = computed(() => this.team().members.filter((m) => m.isActive));

  private readonly lines = computed(
    () => new Map<string, RuleScoreView>(this.mine().rules!.map((r) => [r.ruleId, r])),
  );
  /** "Details": the rules' descriptions are shown. */
  private readonly details = new StoredValue<boolean>(() => detailsKey, false);
  protected readonly showDetails = this.details.value;
  /** The phone's own order of the game's actions (rule ids), null for the game's order. */
  private readonly order = new StoredValue<unknown>(() => orderKey(this.game().id), null);

  /** The actions counted with + and −, in the game's order. */
  private readonly tapped = computed(() => this.game().rules.filter((rule) => tappedTypes.has(rule.type)));
  /** The actions are in the phone's own order ("Game order" sets them back). */
  protected readonly ownOrder = computed(() => hasSavedOrder(this.tapped(), this.order.value()));
  /** "Most used first" has something to sort. */
  protected readonly canSort = computed(() => this.tapped().length > 1);
  /** "Details" has something to show. */
  protected readonly hasDetails = computed(() => this.game().rules.some((rule) => this.description(rule) !== null));

  protected readonly actions = computed<ActionRow[]>(() => {
    const manual = inSavedOrder(this.tapped(), this.order.value()).map((rule) => {
      const count = this.lines().get(rule.id)!.reported + this.queue.delta(this.match().itemId, rule.id);
      const limitReached = rule.limit !== null && count >= rule.limit;
      return { rule, count, limitReached, automatic: false };
    });
    // The streaks are counted by the server from the actions: they have no buttons, so they never sit between them
    const streaks = this.game()
      .rules.filter((rule) => rule.type === 'streak')
      .map((rule) => ({ rule, count: this.lines().get(rule.id)!.reported, limitReached: false, automatic: true }));
    return [...manual, ...streaks];
  });
  protected readonly objectives = computed<ObjectiveRow[]>(() =>
    this.game()
      .rules.filter((rule) => rule.type === 'objective' || rule.type === 'finish')
      .map((rule) => {
        const line = this.lines().get(rule.id)!;
        const override = this.queue.claim(this.match().itemId, rule.id);
        const claim = override === 'reported' ? 'pending' : override === 'cancelled' ? null : line.claim;
        const state = claim === 'pending' ? 'reported' : (claim ?? 'open');
        return { rule, state, isFirst: line.isFirst };
      }),
  );

  /** The rule's description from the game editor, null without one. */
  protected description(rule: RuleView): string | null {
    return rule.description.trim() || null;
  }

  /** "Details": shows or hides the descriptions, on this phone from now on. */
  protected toggleDetails(): void {
    this.details.set(!this.showDetails());
  }

  /**
   * "Most used first": the actions by this match's counts (the taps not sent yet included, as on their rows), kept as
   * the phone's own order of the game. A second tap with the same counts gives the same order.
   */
  protected sortByUse(): void {
    this.order.set(mostUsedFirst(this.tapped(), (rule) => this.actionRow(rule).count));
  }

  /** "Game order": forgets the phone's own order. */
  protected gameOrder(): void {
    this.order.set(null);
  }

  /** "+35", "−20", "±0". */
  protected delta(value: number): string {
    return value === 0 ? '±0' : this.i18n.signed(value);
  }

  /** "+10 each", "−20 each", "+50 each · 5 × Enemies defeated within 10 s". */
  protected points(rule: RuleView): string {
    return withStreak(this.i18n.t('scoring.each', { points: this.i18n.signed(rule.points) }), rule, this.i18n);
  }

  /** "+200 · first team +100", "+300 · ends the game". */
  protected objectiveText(rule: RuleView): string {
    const points = this.i18n.signed(rule.points);
    if (rule.type === 'finish') return this.i18n.t('scoring.finish', { points });
    return rule.firstTeamBonus
      ? this.i18n.t('scoring.firstBonus', { points, bonus: this.i18n.signed(rule.firstTeamBonus) })
      : points;
  }

  /** "+": counts one, or opens "Who scored?" for a per member rule without hot seat. */
  protected add(rule: RuleView): void {
    // The current row, not the one rendered: a second tap may come before the screen shows the first one
    const row = this.actionRow(rule);
    if (this.locked() || row.limitReached) return;
    // Without hot seat, the points of a per member rule go to the member picked
    if (rule.isPerMember && !this.hotSeat()) {
      this.picking.set(rule);
      return;
    }
    this.score(rule, null);
  }

  /** "−": removes the last one counted. */
  protected remove(rule: RuleView): void {
    if (this.locked() || this.actionRow(rule).count <= 0) return;
    this.queue.add({ kind: 'remove', matchId: this.match().itemId, ruleId: rule.id });
    this.last.set(this.i18n.t('scoring.lastRemoved', { rule: rule.name }));
  }

  /** "Who scored?": a member, or the team only (null). */
  protected picked(memberId: string | null): void {
    const rule = this.picking();
    // A second tap before the sheet closed
    if (!rule) return;
    this.picking.set(null);
    this.score(rule, memberId);
  }

  /** "Report reached" / "Cancel report". */
  protected report(rule: RuleView): void {
    const now = this.clock.now();
    // A double tap is one tap: the second one would take the report back at once
    const last = this.reportedAt.get(rule.id);
    if (this.locked() || (last !== undefined && now - last < doubleTapMs)) return;
    this.reportedAt.set(rule.id, now);
    const matchId = this.match().itemId;
    const row = this.objectives().find((r) => r.rule.id === rule.id)!;
    if (row.state === 'reported') {
      this.queue.add({ kind: 'cancel', matchId, ruleId: rule.id });
    } else {
      this.queue.add({ kind: 'report', matchId, ruleId: rule.id, entryId: newId() });
    }
  }

  private actionRow(rule: RuleView): ActionRow {
    return this.actions().find((r) => r.rule.id === rule.id)!;
  }

  private score(rule: RuleView, memberId: string | null): void {
    this.queue.add({ kind: 'score', matchId: this.match().itemId, ruleId: rule.id, entryId: newId(), memberId });
    // Per member points go to the current player in hot seat (the server attributes them), else to the one picked
    const member = !rule.isPerMember
      ? null
      : this.hotSeat()
        ? this.player()
        : memberId && this.members().get(memberId)!;
    const who = member ? member.name : this.i18n.t('scoring.team');
    this.last.set(this.i18n.t('scoring.last', { rule: rule.name, who }));
  }
}
