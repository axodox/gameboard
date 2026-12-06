import { computed, inject, Injectable, signal } from '@angular/core';
import { MemberView, TeamView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { MemberRequest, TeamContext } from '../team-context';

/** The team setup ("Create your team") or the team edit screen ("Your team", from the "Team" button). */
export type FormMode = 'create' | 'edit';

/** A member as the team screens edit it. */
export interface DraftMember {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
  readonly photoConsent: boolean;
  /** The photo to show: the address of the saved one, or a new one (JPEG data URL); null without one. */
  readonly photo: string | null;
  /** The photo was taken, replaced or removed in the draft. */
  readonly photoChanged: boolean;
  /** Added in the draft, not saved yet. */
  readonly isNew: boolean;
}

/** The team setup form. */
export interface CreateDraft {
  readonly name: string;
  readonly color: string | null;
  readonly pin: string;
  readonly members: readonly DraftMember[];
}

export const emptyCreateDraft: CreateDraft = { name: '', color: null, pin: '', members: [] };

/** The members of the team as saved (the base of the edit draft). */
export function savedMembers(team: TeamView): DraftMember[] {
  return team.members.map((member: MemberView) => ({
    id: member.id,
    name: member.name,
    isActive: member.isActive,
    photoConsent: member.photoConsent,
    photo: member.photo,
    photoChanged: false,
    isNew: false,
  }));
}

/** A member as the server takes it. A photo is only kept with the member's consent. */
export function memberRequest(member: DraftMember): MemberRequest {
  const photo = member.photoConsent ? member.photo : null;
  return {
    id: member.id,
    name: member.name.trim(),
    isActive: member.isActive,
    photoConsent: member.photoConsent,
    photo: member.photoChanged && photo ? photo : null,
    removePhoto: !photo && (member.photoChanged || member.photo !== null),
  };
}

function sameMember(a: DraftMember, b: DraftMember): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    a.isActive === b.isActive &&
    a.photoConsent === b.photoConsent &&
    a.photo === b.photo
  );
}

/**
 * The drafts of the team screens, kept while the phone goes between the team form and the member editor (provided
 * by `TeamPage`). The setup draft is the new team; the edit draft holds the changed member list of the team until it
 * is saved or discarded (null while nothing changed: then the screen shows the team as saved, also when the view
 * changes meanwhile).
 */
@Injectable()
export class TeamDraft {
  private readonly context = inject(TeamContext);
  private readonly i18n = inject(I18n);

  private readonly createDraft = signal<CreateDraft>(emptyCreateDraft);
  private readonly editDraft = signal<readonly DraftMember[] | null>(null);

  readonly create = this.createDraft.asReadonly();
  /** The saved members of the phone's team. */
  readonly saved = computed(() => {
    const team = this.context.team();
    return team ? savedMembers(team) : [];
  });
  /** The members on the edit screen: the draft, or the team as saved. */
  readonly editMembers = computed(() => this.editDraft() ?? this.saved());
  /** The changes of the edit draft, described for "Unsaved changes" (empty while there are none). */
  readonly changes = computed(() => (this.editDraft() ? this.describe() : []));

  /** The members of the form. */
  members(mode: FormMode): readonly DraftMember[] {
    return mode === 'create' ? this.createDraft().members : this.editMembers();
  }

  /** Changes the team setup fields. */
  updateCreate(change: Partial<Omit<CreateDraft, 'members'>>): void {
    this.createDraft.update((draft) => ({ ...draft, ...change }));
  }

  /** Puts a new member at the end, or replaces the member with its id. */
  saveMember(mode: FormMode, member: DraftMember): void {
    const list = this.members(mode);
    const index = list.findIndex((m) => m.id === member.id);
    this.setMembers(
      mode,
      index < 0 ? [...list, member] : list.map((m, i) => (i === index ? member : m)),
    );
  }

  removeMember(mode: FormMode, id: string): void {
    this.setMembers(
      mode,
      this.members(mode).filter((m) => m.id !== id),
    );
  }

  /** Moves a member to another place in the hot seat order. */
  move(mode: FormMode, from: number, to: number): void {
    const list = [...this.members(mode)];
    if (from === to || to < 0 || to >= list.length) return;
    const [member] = list.splice(from, 1);
    list.splice(to, 0, member);
    this.setMembers(mode, list);
  }

  /** The on / off switch. */
  toggle(id: string): void {
    this.setMembers(
      'edit',
      this.editMembers().map((m) => (m.id === id ? { ...m, isActive: !m.isActive } : m)),
    );
  }

  /** Discards the edit draft. */
  discard(): void {
    this.editDraft.set(null);
  }

  /** Starts a new team setup (after the team was created, or cancelled). */
  resetCreate(): void {
    this.createDraft.set(emptyCreateDraft);
  }

  private setMembers(mode: FormMode, members: readonly DraftMember[]): void {
    if (mode === 'create') {
      this.createDraft.update((draft) => ({ ...draft, members }));
      return;
    }
    // A draft which is back to the saved team has no changes
    const saved = this.saved();
    const same =
      members.length === saved.length && members.every((m, i) => sameMember(m, saved[i]) && m.id === saved[i].id);
    this.editDraft.set(same ? null : members);
  }

  private describe(): string[] {
    const t = (key: Parameters<I18n['t']>[0], name: string) => this.i18n.t(key, { name });
    const saved = new Map(this.saved().map((m) => [m.id, m]));
    const draft = this.editMembers();
    const ids = new Set(draft.map((m) => m.id));
    const roles = new Map(
      this.context
        .view()
        ?.match?.teams.find((team) => team.teamId === this.context.team()?.id)
        ?.members.map((m) => [m.memberId, m.role]) ?? [],
    );
    const running = ['matchRunning', 'matchPaused'].includes(this.context.view()?.phase ?? '');
    const lines: string[] = [];
    for (const member of draft) {
      const before = saved.get(member.id);
      if (!before) {
        lines.push(t('teamForm.change.added', member.name.trim()));
        continue;
      }
      if (before.isActive !== member.isActive) {
        // A disabled player or spy finishes the current round (someone else takes over), then is skipped
        const role = roles.get(member.id);
        const inRound = running && role !== undefined && role !== 'none' && role !== 'off';
        lines.push(
          t(
            member.isActive
              ? 'teamForm.change.on'
              : inRound
                ? 'teamForm.change.offInRound'
                : 'teamForm.change.off',
            member.name,
          ),
        );
      }
      if (before.name.trim() !== member.name.trim()) {
        lines.push(t('teamForm.change.renamed', member.name.trim()));
      }
      if (before.photo !== member.photo || before.photoConsent !== member.photoConsent) {
        lines.push(t('teamForm.change.photo', member.name.trim()));
      }
    }
    for (const [id, member] of saved) {
      if (!ids.has(id)) lines.push(t('teamForm.change.removed', member.name));
    }
    const order = draft.filter((m) => saved.has(m.id)).map((m) => m.id);
    const savedOrder = [...saved.keys()].filter((id) => ids.has(id));
    if (order.join() !== savedOrder.join()) lines.push(this.i18n.t('teamForm.change.order'));
    return lines;
  }
}
