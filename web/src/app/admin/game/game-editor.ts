import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  signal,
} from '@angular/core';
import { GameDocument, parseTimeSpan, RuleDocument, timeSpan } from '../../core/api/library';
import { RuleType } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { formatSigned } from '../../core/i18n/format';
import { gameIconNames, GameIcon, ruleTypeLooks } from '../shared/icons';
import { DragGrip } from '../shared/drag-grip';
import { Stepper } from '../shared/stepper';
import { streakText } from '../../shared/event-texts';
import { moveByKey } from '../../shared/reorder-keys';
import {
  defaultRoundSeconds,
  defaultSpySeconds,
  limits,
  maxNameLength,
  newRule,
  ruleTypes,
  withType,
} from './game-rules';

/** A row of the rules list. */
interface RuleRow {
  readonly rule: RuleDocument;
  readonly icon: string;
  readonly color: string;
  readonly name: string;
  readonly desc: string;
  readonly type: TranslationKey;
  readonly points: string;
  readonly flags: readonly { readonly text: string; readonly tone: string }[];
}

/**
 * The game editor: the general settings (name, description, icon, match length, hot seat, spies), the scoring rules,
 * and the editor of the selected rule (type, points, first team bonus, per member, limit, streak). It edits `game`
 * in place; the page around it saves it (the library's game, or a match's own copy in the event editor).
 *
 * The rules are reordered by dragging their handle (or with the arrow keys on it): their order is the order the team
 * phones, the referee and the big screen list them in (the big screen puts the rules which scored first).
 *
 * Rules which were saved (`savedRules`) are switched off and on rather than deleted, as played matches and streaks
 * refer to them; a rule added since the last save is deleted for good.
 */
@Component({
  selector: 'app-game-editor',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, TranslatePipe, GameIcon, Stepper, DragGrip],
  templateUrl: './game-editor.html',
  styleUrls: ['../shared/admin.css', './game-editor.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameEditor {
  private readonly i18n = inject(I18n);

  readonly game = model.required<GameDocument>();
  /** The ids of the rules the saved version has. */
  readonly savedRules = input<ReadonlySet<string>>(new Set());

  protected readonly icons = gameIconNames;
  protected readonly types = ruleTypes;
  protected readonly limits = limits;
  protected readonly maxName = maxNameLength;
  protected readonly looks = ruleTypeLooks;
  protected readonly showRemoved = signal(false);
  /** The selected rule: the first one when the editor opens, or when the selected one is gone (Discard). */
  protected readonly selectedId = linkedSignal<GameDocument, string | null>({
    source: this.game,
    computation: (game, previous) =>
      previous && game.rules.some((rule) => rule.id === previous.value)
        ? previous.value
        : firstActive(game),
  });

  protected readonly matchMinutes = computed(() => parseTimeSpan(this.game().matchLength) / 60);
  protected readonly roundSeconds = computed(() => parseTimeSpan(this.game().hotSeatInterval));
  protected readonly spySeconds = computed(() => parseTimeSpan(this.game().spySwapInterval));
  protected readonly hotSeat = computed(() => this.roundSeconds() > 0);
  protected readonly spies = computed(() => this.spySeconds() > 0);

  /** "Members take turns of 60 s, with one member of each team spying on the other team. 25 minute matches." */
  protected readonly howItPlays = computed(() => {
    const params = {
      seconds: this.roundSeconds(),
      spy: this.spySeconds() / 60,
      minutes: this.matchMinutes(),
    };
    const key: TranslationKey = this.hotSeat()
      ? this.spies()
        ? 'gameEditor.how.hotSeatSpies'
        : 'gameEditor.how.hotSeat'
      : this.spies()
        ? 'gameEditor.how.freeSpies'
        : 'gameEditor.how.free';
    return this.i18n.t(key, params);
  });

  protected readonly removedCount = computed(
    () => this.game().rules.filter((rule) => !rule.isActive).length,
  );
  protected readonly activeCount = computed(() => this.game().rules.length - this.removedCount());
  protected readonly rows = computed(() =>
    this.game()
      .rules.filter((rule) => this.isShown(rule))
      .map((rule) => this.row(rule)),
  );
  protected readonly selected = computed(
    () => this.game().rules.find((rule) => rule.id === this.selectedId()) ?? null,
  );
  /** The positive actions the selected streak can count (the one it counts also when it was switched off). */
  protected readonly streakBases = computed(() =>
    this.game().rules.filter(
      (rule) =>
        rule.type === 'positive' &&
        (rule.isActive || rule.id === this.selected()!.streak!.baseRuleId) &&
        rule.id !== this.selectedId(),
    ),
  );
  /**
   * The action the selected streak counts is one of the choices. If not (none yet, or it is no positive action any
   * more), the list shows "Pick an action": otherwise it would seem to show its first choice, which picking would not
   * change.
   */
  protected readonly streakBaseOffered = computed(() =>
    this.streakBases().some((rule) => rule.id === this.selected()!.streak!.baseRuleId),
  );

  // ----- General -----

  protected setName(event: Event): void {
    this.update({ name: (event.target as HTMLInputElement).value });
  }

  protected setDescription(event: Event): void {
    this.update({ description: (event.target as HTMLTextAreaElement).value });
  }

  protected setIcon(icon: string): void {
    this.update({ icon });
  }

  protected setMatchMinutes(minutes: number): void {
    this.update({ matchLength: timeSpan(minutes * 60) });
  }

  protected toggleHotSeat(): void {
    this.update({ hotSeatInterval: timeSpan(this.hotSeat() ? 0 : defaultRoundSeconds) });
  }

  protected setRoundSeconds(seconds: number): void {
    this.update({ hotSeatInterval: timeSpan(seconds) });
  }

  protected toggleSpies(): void {
    this.update({ spySwapInterval: timeSpan(this.spies() ? 0 : defaultSpySeconds) });
  }

  protected setSpyMinutes(minutes: number): void {
    this.update({ spySwapInterval: timeSpan(minutes * 60) });
  }

  // ----- Rules -----

  protected select(rule: RuleDocument): void {
    this.selectedId.set(rule.id);
  }

  /** Selects the rule `id` (saving found a problem in it), showing it also when it is switched off. */
  selectRule(id: string): void {
    this.selectedId.set(id);
    if (!this.game().rules.find((rule) => rule.id === id)!.isActive) this.showRemoved.set(true);
  }

  protected addRule(): void {
    const rule = newRule();
    this.update({ rules: [...this.game().rules, rule] });
    this.selectedId.set(rule.id);
  }

  protected toggleRemoved(): void {
    this.showRemoved.update((shown) => !shown);
  }

  protected dropped(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex !== event.currentIndex)
      this.moveRule(event.previousIndex, event.currentIndex);
  }

  /** The arrow keys on a handle move its rule up or down; the focus stays on the moved rule's handle. */
  protected key(event: KeyboardEvent, index: number): void {
    moveByKey(event, index, this.rows().length, (from, to) => this.moveRule(from, to));
  }

  protected setRuleName(event: Event): void {
    this.updateRule({ name: (event.target as HTMLInputElement).value });
  }

  protected setRuleDescription(event: Event): void {
    this.updateRule({ description: (event.target as HTMLInputElement).value });
  }

  protected setType(type: RuleType): void {
    const rule = this.selected()!;
    this.replaceRule(withType(rule, type, this.game()));
  }

  /** The size of the points: negative actions subtract it. */
  protected setPoints(size: number): void {
    this.updateRule({ points: this.selected()!.type === 'negative' ? -size : size });
  }

  protected setBonus(bonus: number): void {
    this.updateRule({ firstTeamBonus: bonus || null });
  }

  protected setLimit(limit: number): void {
    this.updateRule({ limit: limit || null });
  }

  protected togglePerMember(): void {
    this.updateRule({ isPerMember: !this.selected()!.isPerMember });
  }

  protected setStreakBase(event: Event): void {
    this.updateStreak({ baseRuleId: (event.target as HTMLSelectElement).value });
  }

  protected setStreakNumber(field: 'count' | 'windowSeconds', event: Event): void {
    const input = event.target as HTMLInputElement;
    const range = field === 'count' ? limits.streakCount : limits.streakWindow;
    // A number field gives '' for anything which is not a number: the number it had comes back
    const value =
      input.value === '' ? this.selected()!.streak![field] : Math.round(Number(input.value));
    const clamped = Math.min(range.max, Math.max(range.min, value));
    input.value = String(clamped);
    this.updateStreak({ [field]: clamped });
  }

  /** "Remove rule" switches a saved rule off (restorable), and deletes one added since the last save. */
  protected removeRule(): void {
    const rule = this.selected()!;
    if (this.savedRules().has(rule.id)) {
      this.updateRule({ isActive: !rule.isActive });
      return;
    }
    // The selection moves to the first rule, as the selected one is gone
    this.update({ rules: this.game().rules.filter((r) => r.id !== rule.id) });
  }

  protected isSaved(rule: RuleDocument): boolean {
    return this.savedRules().has(rule.id);
  }

  protected typeLabel(type: RuleType): TranslationKey {
    return `gameEditor.type.${type}`;
  }

  protected typeHelp(type: RuleType): TranslationKey {
    return `gameEditor.typeHelp.${type}`;
  }

  protected iconLabel(icon: string): TranslationKey {
    return `gameEditor.icon.${icon}` as TranslationKey;
  }

  protected pointsLabel(type: RuleType): TranslationKey {
    return type === 'negative'
      ? 'gameEditor.pointsLost'
      : type === 'positive'
        ? 'gameEditor.pointsEach'
        : 'gameEditor.points';
  }

  /** Switched off rules are only listed with "Show removed". */
  private isShown(rule: RuleDocument): boolean {
    return rule.isActive || this.showRemoved();
  }

  /**
   * Moves the listed rule at `from` to `to` (places in the list). Hidden rules (switched off) keep their places among
   * the game's rules: the listed ones change places around them.
   */
  private moveRule(from: number, to: number): void {
    const listed = this.rows().map((row) => row.rule);
    moveItemInArray(listed, from, to);
    let next = 0;
    this.update({
      rules: this.game().rules.map((rule) => (this.isShown(rule) ? listed[next++] : rule)),
    });
  }

  private update(patch: Partial<GameDocument>): void {
    this.game.set({ ...this.game(), ...patch });
  }

  private updateRule(patch: Partial<RuleDocument>): void {
    this.replaceRule({ ...this.selected()!, ...patch });
  }

  private updateStreak(patch: Partial<NonNullable<RuleDocument['streak']>>): void {
    const rule = this.selected()!;
    this.replaceRule({ ...rule, streak: { ...rule.streak!, ...patch } });
  }

  private replaceRule(rule: RuleDocument): void {
    this.update({ rules: this.game().rules.map((r) => (r.id === rule.id ? rule : r)) });
  }

  private row(rule: RuleDocument): RuleRow {
    const look = ruleTypeLooks[rule.type];
    const flags: { text: string; tone: string }[] = [];
    if (rule.firstTeamBonus)
      flags.push({
        text: this.i18n.t('gameEditor.flag.first', { points: rule.firstTeamBonus }),
        tone: '',
      });
    if (rule.isPerMember) flags.push({ text: this.i18n.t('gameEditor.flag.perMember'), tone: '' });
    if (rule.limit)
      flags.push({ text: this.i18n.t('gameEditor.flag.max', { count: rule.limit }), tone: '' });
    if (rule.type === 'streak')
      flags.push({ text: this.i18n.t('gameEditor.flag.check'), tone: 'yellow' });
    if (!rule.isActive) flags.push({ text: this.i18n.t('gameEditor.flag.removed'), tone: 'pink' });
    return {
      rule,
      icon: look.icon,
      color: look.color,
      name: rule.name || this.i18n.t('gameEditor.newRule'),
      desc: rule.streak ? this.streakText(rule.streak) : rule.description,
      type: this.typeLabel(rule.type),
      points: formatSigned(rule.points, this.i18n.locale()),
      flags,
    };
  }

  /** "5 × Enemies defeated within 10 s". */
  private streakText(streak: NonNullable<RuleDocument['streak']>): string {
    const base = this.game().rules.find((rule) => rule.id === streak.baseRuleId);
    const action = base
      ? base.name || this.i18n.t('gameEditor.newRule')
      : this.i18n.t('gameEditor.pickAction');
    return streakText({ action, count: streak.count, windowSeconds: streak.windowSeconds }, this.i18n);
  }
}

function firstActive(game: GameDocument): string | null {
  return game.rules.find((rule) => rule.isActive)?.id ?? null;
}
