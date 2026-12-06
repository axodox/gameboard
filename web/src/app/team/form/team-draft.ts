import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { MemberView, TeamView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { DeviceStorage } from '../../core/storage/device-storage';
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

/**
 * The changed member list of the team, made with the session `token` (one of another team's session is not used; the
 * same phone signing in to the same team again gets the same token, so "Sign in again" discards the draft).
 */
interface EditDraft {
  readonly token: string | null;
  readonly members: readonly DraftMember[];
}

/** The drafts as the device keeps them (`gameboard.team.draft.{event}`). */
interface StoredDrafts {
  readonly create: CreateDraft;
  readonly edit: EditDraft | null;
}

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
 * The drafts of the team screens (provided by `TeamPage`). The setup draft is the new team; the edit draft holds the
 * changed member list of the team until it is saved or discarded (null while nothing changed: then the screen shows
 * the team as saved, also when the view changes meanwhile).
 *
 * The device keeps them per event, photos included, so a reload (mobile browsers often reload the tab after the
 * camera app took a photo), the back button or a closed tab lose nothing. The edit draft belongs to the session it
 * was made in: "Sign in again" discards it (another phone may have changed the team meanwhile), and a draft of
 * another session (another team) is not used.
 * Once the first match started, its names, photos and removed members go back to the saved team (they cannot change
 * any more), and the rest of it (new members, switches, order) can still be saved.
 */
@Injectable()
export class TeamDraft {
  private readonly context = inject(TeamContext);
  private readonly i18n = inject(I18n);
  private readonly storage = inject(DeviceStorage);

  private readonly createDraft = signal<CreateDraft>(emptyCreateDraft);
  private readonly editDraft = signal<EditDraft | null>(null);

  readonly create = this.createDraft.asReadonly();
  /** Something was entered in the team setup. */
  readonly hasCreate = computed(() => {
    const draft = this.createDraft();
    return draft.name !== '' || draft.color !== null || draft.pin !== '' || draft.members.length > 0;
  });
  /** The saved members of the phone's team. */
  readonly saved = computed(() => {
    const team = this.context.team();
    return team ? savedMembers(team) : [];
  });
  /** The edit draft of this session, as far as the event still allows it; null without one. */
  private readonly current = computed(() => {
    const draft = this.editDraft();
    if (!draft || draft.token !== this.context.token()) return null;
    return this.context.view()?.registrationOpen ? draft.members : this.allowed(draft.members);
  });
  /** The members on the edit screen: the draft, or the team as saved. */
  readonly editMembers = computed(() => this.current() ?? this.saved());
  /** The changes of the edit draft, described for "Unsaved changes" (empty while there are none). */
  readonly changes = computed(() => (this.current() ? this.describe() : []));

  constructor() {
    effect(() => {
      const event = this.context.event();
      untracked(() => this.load(event));
    });
  }

  /** The members of the form. */
  members(mode: FormMode): readonly DraftMember[] {
    return mode === 'create' ? this.createDraft().members : this.editMembers();
  }

  /** Changes the team setup fields. */
  updateCreate(change: Partial<Omit<CreateDraft, 'members'>>): void {
    this.createDraft.update((draft) => ({ ...draft, ...change }));
    this.save();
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
    this.save();
  }

  /** Starts a new team setup (after the team was created, or cancelled). */
  resetCreate(): void {
    this.createDraft.set(emptyCreateDraft);
    this.save();
  }

  private setMembers(mode: FormMode, members: readonly DraftMember[]): void {
    if (mode === 'create') {
      this.createDraft.update((draft) => ({ ...draft, members }));
    } else {
      // A draft which is back to the saved team has no changes
      const saved = this.saved();
      const same =
        members.length === saved.length && members.every((m, i) => sameMember(m, saved[i]) && m.id === saved[i].id);
      this.editDraft.set(same ? null : { token: this.context.token(), members });
    }
    this.save();
  }

  /**
   * The draft without what cannot change once the first match started: the saved members keep their saved name and
   * photo (their switch is the draft's), and the ones the draft removed come back at their saved place.
   */
  private allowed(draft: readonly DraftMember[]): DraftMember[] {
    const saved = this.saved();
    const savedById = new Map(saved.map((m) => [m.id, m]));
    const members = draft.map((m) => {
      const before = savedById.get(m.id);
      return before ? { ...before, isActive: m.isActive } : m;
    });
    const ids = new Set(draft.map((m) => m.id));
    saved.forEach((member, index) => {
      if (!ids.has(member.id)) members.splice(index, 0, member);
    });
    return members;
  }

  private load(event: string): void {
    let stored: StoredDrafts | null = null;
    try {
      stored = JSON.parse(this.storage.get(storageKey(event)) ?? 'null') as StoredDrafts | null;
    } catch {
      // Not readable (an older version wrote it): no drafts
    }
    // A phone which is signed in created its team (and was reloaded before it left the setup) or uses another one
    this.createDraft.set((!this.context.token() && stored?.create) || emptyCreateDraft);
    this.editDraft.set(stored?.edit ?? null);
  }

  private save(): void {
    const key = storageKey(this.context.event());
    const drafts: StoredDrafts = { create: this.createDraft(), edit: this.editDraft() };
    if (!this.hasCreate() && !drafts.edit) this.storage.remove(key);
    else this.storage.set(key, JSON.stringify(drafts));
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

function storageKey(event: string): string {
  return `gameboard.team.draft.${event}`;
}
