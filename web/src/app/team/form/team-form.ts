import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { CommandId } from '../../core/api/command-id';
import { ApiError } from '../../core/api/api-error';
import { sameColor, teamColors, withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { Confirmation } from '../../shared/confirm-sheet/confirmation';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { pinMaxLength, pinMinLength } from '../../shared/pin-keypad/pin-keypad';
import { SlideToConfirm } from '../../shared/slide-to-confirm/slide-to-confirm';
import { TeamContext } from '../team-context';
import { MemberList, MemberMove, MemberRow } from './member-list';
import { DraftMember, FormMode, memberRequest, TeamDraft } from './team-draft';

/** The note of a member on the edit screen, by its role in the running match. */
const roleNotes: Partial<Record<string, TranslationKey>> = {
  playing: 'teamForm.note.playing',
  playerAndSpy: 'teamForm.note.playing',
  spying: 'teamForm.note.spying',
};

/**
 * The team screen: "Create your team" (name, color, PIN, members; slide to create) before the team exists, and "Your
 * team" from the "Team" button during the event (name, color and PIN locked; members added, switched on / off and
 * reordered as a draft, saved with a slide). What can change follows the event: names and photos until the first
 * match, the order except during a match, nothing once the event is finished.
 */
@Component({
  selector: 'app-team-form',
  imports: [PhoneLayout, MemberList, SlideToConfirm, TranslatePipe],
  host: { '[style.--accent]': 'accent()' },
  templateUrl: './team-form.html',
  styleUrl: './team-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamForm {
  readonly mode = input.required<FormMode>();

  protected readonly context = inject(TeamContext);
  protected readonly draft = inject(TeamDraft);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly confirmation = inject(Confirmation);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The team was created on this screen. */
  protected readonly created = signal(false);
  /** The last edit was saved (until the next change). */
  protected readonly saved = signal(false);
  private readonly commandId = new CommandId();

  protected readonly creating = computed(() => this.mode() === 'create');
  protected readonly view = this.context.view;
  // Shown once the team's view is there (or while creating)
  protected readonly name = computed(() =>
    this.creating() ? this.draft.create().name : this.context.team()!.name,
  );
  protected readonly color = computed(() =>
    this.creating() ? this.draft.create().color : (this.context.team()?.color ?? null),
  );
  protected readonly accent = computed(() => this.color() ?? '#F2F4F8');
  protected readonly tint = computed(() => withAlpha(this.accent(), 0.2));
  protected readonly members = computed(() => this.draft.members(this.mode()));

  private readonly phase = computed(() => this.view()?.phase);
  private readonly finished = computed(
    () => this.phase() === 'finished' || this.phase() === 'revealed' || !!this.view()?.archivedAt,
  );
  private readonly running = computed(
    () => this.phase() === 'matchRunning' || this.phase() === 'matchPaused',
  );
  /** Name, color and PIN: only while creating. */
  protected readonly locked = computed(() => !this.creating() || this.created());
  protected readonly canAdd = computed(() =>
    this.creating() ? !this.created() : !this.finished(),
  );
  protected readonly canReorder = computed(() =>
    this.creating() ? !this.created() : !this.finished() && !this.running(),
  );
  protected readonly canSwitch = computed(
    () => !this.creating() && !this.finished() && !this.view()?.registrationOpen,
  );

  /** The colors of the other teams, which cannot be picked. */
  private readonly taken = computed(() => {
    if (this.locked()) return [];
    return (this.view()?.teams ?? []).map((team) => team.color);
  });
  protected readonly swatches = computed(() => {
    const color = this.color();
    return teamColors.map((swatch) => {
      const taken = this.taken().some((other) => sameColor(other, swatch.hex));
      const name = this.i18n.t(`colors.${swatch.key}`);
      return {
        ...swatch,
        taken,
        selected: color !== null && sameColor(color, swatch.hex),
        label: taken ? this.i18n.t('teamForm.colorTaken', { color: name }) : name,
      };
    });
  });

  protected readonly rows = computed<MemberRow[]>(() =>
    this.members().map((member) => ({
      member,
      note: this.note(member),
      editable: this.memberEditable(member),
    })),
  );

  /** What the team setup still needs, empty when it can be created. */
  protected readonly missing = computed(() => {
    const draft = this.draft.create();
    const missing: TranslationKey[] = [];
    if (!draft.name.trim()) missing.push('teamForm.missing.name');
    if (!draft.color || this.swatches().find((s) => s.selected)!.taken) {
      missing.push('teamForm.missing.color');
    }
    if (draft.pin.length < pinMinLength) missing.push('teamForm.missing.pin');
    if (draft.members.length === 0) missing.push('teamForm.missing.members');
    return missing.map((key) => this.i18n.t(key));
  });
  /** Why the team cannot be created now: registration closed, all slots taken. */
  protected readonly blocked = computed<TranslationKey | null>(() => {
    const view = this.view();
    if (!view || this.created()) return null;
    if (!view.registrationOpen) return 'teamForm.closed';
    return view.teams.length >= view.maxTeams ? 'teamForm.full' : null;
  });
  protected readonly dirty = computed(() => this.draft.changes().length > 0);
  protected readonly headerSub = computed(() => {
    const view = this.view();
    if (this.creating()) return this.i18n.t('teamForm.registration', { event: view?.name ?? '' });
    return this.running() && view?.match
      ? this.i18n.t('teamForm.inProgress', { number: view.match.number })
      : (view?.name ?? '');
  });

  /** The hint next to the members' heading: what the phone can do with them now. */
  protected readonly membersHint = computed<TranslationKey | null>(() => {
    if (this.canSwitch()) return 'teamForm.switchHint';
    // Reordering needs two members at least
    return this.canReorder() && this.members().length > 1 ? 'teamForm.dragHint' : null;
  });

  protected readonly pinMax = pinMaxLength;

  constructor() {
    // A new change hides "Saved"
    effect(() => {
      if (this.dirty()) untracked(() => this.saved.set(false));
    });
    // The setup of a created team is done, also when the phone leaves without "Continue" (the back button)
    inject(DestroyRef).onDestroy(() => {
      if (this.created()) this.draft.resetCreate();
    });
  }

  protected setName(event: Event): void {
    this.draft.updateCreate({ name: (event.target as HTMLInputElement).value });
  }

  protected pickColor(hex: string): void {
    this.draft.updateCreate({ color: hex });
  }

  /** The PIN field takes digits only. */
  protected setPin(event: Event): void {
    const input = event.target as HTMLInputElement;
    const pin = input.value.replace(/\D/g, '').slice(0, pinMaxLength);
    input.value = pin;
    this.draft.updateCreate({ pin });
  }

  protected move(move: MemberMove): void {
    this.draft.move(this.mode(), move.from, move.to);
  }

  protected toggle(id: string): void {
    this.draft.toggle(id);
  }

  protected editMember(id: string): void {
    void this.router.navigate(this.formPath('member', id));
  }

  protected addMember(): void {
    void this.router.navigate(this.formPath('member', 'add'));
  }

  /** "Slide to create the team". */
  protected async createTeam(slider: SlideToConfirm): Promise<void> {
    const draft = this.draft.create();
    const request = {
      name: draft.name.trim(),
      color: draft.color!,
      pin: draft.pin,
      members: draft.members.map(memberRequest),
    };
    await this.run(slider, async () => {
      await this.context.createTeam(request, this.commandId.for(request));
      this.created.set(true);
    });
  }

  /** "Slide to save changes": the whole member list, as the draft has it. */
  protected async saveChanges(slider: SlideToConfirm): Promise<void> {
    const body = { members: this.draft.editMembers().map(memberRequest) };
    await this.run(slider, async () => {
      const version = await this.context.command('PUT', '/members', body, this.commandId.for(body));
      // The draft goes once the view shows the saved team, so the screen does not show the old one meanwhile
      await this.context.shown(version);
      this.draft.discard();
      this.saved.set(true);
    });
  }

  /**
   * Back to the controller. Cancelling the team setup discards it, after asking when something was entered; the edit
   * draft stays (the phone keeps it until it is saved or discarded).
   */
  protected async home(): Promise<void> {
    if (this.creating() && !this.created() && this.draft.hasCreate() && !(await this.confirmDiscard())) return;
    if (this.creating()) this.draft.resetCreate();
    void this.router.navigate(['/team', this.context.event()]);
  }

  /** "Discard this team setup?": resolves true once the slide confirmed it. */
  private confirmDiscard(): Promise<boolean> {
    return this.confirmation.open({
      title: this.i18n.t('teamForm.discardSetup'),
      detail: this.i18n.t('teamForm.discardSetupDetail'),
      slideLabel: this.i18n.t('teamForm.slideDiscard'),
      color: 'var(--red)',
      action: () => Promise.resolve(),
    });
  }

  private async run(slider: SlideToConfirm, action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (error) {
      // Sent again after a lost answer, the same request runs once; a refused one is a new request next time
      if (!(error instanceof ApiError && error.isOffline)) this.commandId.reset();
      this.error.set(this.i18n.error(error));
      slider.reset();
    } finally {
      this.busy.set(false);
    }
  }

  private formPath(...rest: string[]): string[] {
    return ['/team', this.context.event(), this.creating() ? 'new' : 'edit', ...rest];
  }

  private memberEditable(member: DraftMember): boolean {
    if (this.creating()) return !this.created();
    return !this.finished() && (member.isNew || !!this.view()?.registrationOpen);
  }

  private note(member: DraftMember): string {
    if (this.creating()) return member.photo ? '' : this.i18n.t('teamForm.note.noPhoto');
    if (member.isNew) return this.i18n.t('teamForm.note.new');
    if (!member.isActive) return this.i18n.t('teamForm.note.off');
    const roles = this.view()?.match?.teams.find((t) => t.teamId === this.context.team()?.id);
    const role = this.running() ? roles?.members.find((m) => m.memberId === member.id) : undefined;
    const key = role?.next === 'player' ? 'teamForm.note.nextPlayer' : roleNotes[role?.role ?? ''];
    return this.i18n.t(key ?? 'teamForm.note.active');
  }
}
