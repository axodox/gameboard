import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { newId } from '../../core/ids';
import { Avatar } from '../../shared/avatar/avatar';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { TeamContext } from '../team-context';
import { PhotoCrop } from './photo-crop';
import { centered, Crop, loadPhoto, PickedImage, renderCrop, scaledSize } from './photos';
import { DraftMember, FormMode, TeamDraft } from './team-draft';

/** The photo of the member being edited: none, the one it had, or one just picked (being cropped). */
type PhotoState =
  | { readonly kind: 'none' }
  | { readonly kind: 'kept'; readonly url: string }
  | PickedPhoto;

/** A photo just picked, being cropped. */
interface PickedPhoto {
  readonly kind: 'picked';
  readonly picked: PickedImage;
  readonly crop: Crop;
}

/** The diameter of the preview avatar, in px. */
const previewPx = 70;

/**
 * "Add member" / "Edit member" of the team setup and edit screens: name, photo (taken or from the gallery, cropped
 * into a circle) and the photo consent. The member goes into the team draft, which the team screen saves.
 */
@Component({
  selector: 'app-member-editor',
  imports: [PhoneLayout, PhotoCrop, Avatar, TranslatePipe],
  host: { '[style.--accent]': 'color()' },
  templateUrl: './member-editor.html',
  styleUrl: './member-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberEditor {
  readonly mode = input.required<FormMode>();
  /** The member's id, or `add` for a new one (from the address). */
  readonly member = input.required<string>();

  private readonly context = inject(TeamContext);
  private readonly draft = inject(TeamDraft);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly camera = viewChild.required<ElementRef<HTMLInputElement>>('camera');
  private readonly gallery = viewChild.required<ElementRef<HTMLInputElement>>('gallery');

  protected readonly name = signal('');
  protected readonly consent = signal(false);
  protected readonly photo = signal<PhotoState>({ kind: 'none' });
  protected readonly photoError = signal(false);
  /** The member the fields were filled from (later changes of the view must not overwrite the entries). */
  private startedWith: string | null = null;

  /** The member as the draft has it, null for a new one. */
  protected readonly existing = computed(
    () => this.draft.members(this.mode()).find((m) => m.id === this.member()) ?? null,
  );
  protected readonly color = computed(() =>
    this.mode() === 'create'
      ? (this.draft.create().color ?? '#F2F4F8')
      : (this.context.team()?.color ?? '#F2F4F8'),
  );
  protected readonly teamName = computed(() =>
    this.mode() === 'create'
      ? this.draft.create().name.trim() || this.i18n.t('teamForm.createTitle')
      : (this.context.team()?.name ?? ''),
  );
  /** Members can be removed from a draft, and from the team before the first match. */
  protected readonly removable = computed(() => {
    const member = this.existing();
    return (
      member !== null &&
      (this.mode() === 'create' || member.isNew || !!this.context.view()?.registrationOpen)
    );
  });
  protected readonly canSave = computed(() => this.name().trim() !== '');
  protected readonly halo = computed(() => {
    const color = this.color();
    return `radial-gradient(closest-side, ${withAlpha(color, 0.7)} 62%, ${withAlpha(color, 0.25)} 80%, ${withAlpha(color, 0)} 100%)`;
  });
  /** The photo on the preview: the picked one as cropped (without consent: the initial). */
  protected readonly preview = computed(() => {
    const photo = this.photo();
    if (!this.consent() || photo.kind !== 'picked') return null;
    const size = scaledSize(photo.picked, photo.crop.zoom);
    return {
      url: photo.picked.url,
      width: size.width * previewPx,
      height: size.height * previewPx,
      transform: `translate(calc(-50% + ${photo.crop.x * previewPx}px), calc(-50% + ${photo.crop.y * previewPx}px))`,
    };
  });
  protected readonly keptPhoto = computed(() => {
    const photo = this.photo();
    return this.consent() && photo.kind === 'kept' ? photo.url : null;
  });

  constructor() {
    // The fields start from the member of the draft; a member the draft does not have (a reload) is not edited
    effect(() => {
      const [member, id] = [this.existing(), this.member()];
      untracked(() => {
        if (member && this.startedWith !== id) this.start(member);
        else if (!member && id !== 'add') this.back();
      });
    });
    inject(DestroyRef).onDestroy(() => this.release(this.photo()));
  }

  protected setName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected setConsent(event: Event): void {
    this.consent.set((event.target as HTMLInputElement).checked);
  }

  protected takePhoto(): void {
    this.camera().nativeElement.click();
  }

  protected pickPhoto(): void {
    this.gallery().nativeElement.click();
  }

  /** A photo was taken or picked. */
  protected async picked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // The same file can be picked again
    input.value = '';
    if (!file) return;
    this.photoError.set(false);
    try {
      const picked = await loadPhoto(file);
      // The consent stays as it was: the person in the photo ticks it themselves (the preview follows it)
      this.setPhoto({ kind: 'picked', picked, crop: centered });
    } catch {
      this.photoError.set(true);
    }
  }

  protected cropped(photo: PickedPhoto, crop: Crop): void {
    this.photo.set({ ...photo, crop });
  }

  protected removePhoto(): void {
    this.setPhoto({ kind: 'none' });
  }

  /** "Add to team" / "Done": the member goes into the draft. */
  protected save(): void {
    if (!this.canSave()) return;
    const existing = this.existing();
    const state = this.photo();
    const photo =
      state.kind === 'picked'
        ? renderCrop(state.picked, state.crop, this.document)
        : state.kind === 'kept'
          ? state.url
          : null;
    const member: DraftMember = {
      id: existing?.id ?? newId(),
      name: this.name().trim(),
      isActive: existing?.isActive ?? true,
      photoConsent: this.consent(),
      photo,
      photoChanged: !!existing?.photoChanged || photo !== (existing?.photo ?? null),
      isNew: existing?.isNew ?? true,
    };
    this.draft.saveMember(this.mode(), member);
    this.back();
  }

  protected remove(): void {
    this.draft.removeMember(this.mode(), this.member());
    this.back();
  }

  protected back(): void {
    void this.router.navigate(['/team', this.context.event(), this.mode() === 'create' ? 'new' : 'edit']);
  }

  private start(member: DraftMember): void {
    this.startedWith = member.id;
    this.name.set(member.name);
    this.consent.set(member.photoConsent);
    this.setPhoto(member.photo ? { kind: 'kept', url: member.photo } : { kind: 'none' });
  }

  private setPhoto(photo: PhotoState): void {
    this.release(this.photo());
    this.photo.set(photo);
  }

  private release(photo: PhotoState): void {
    if (photo.kind === 'picked') URL.revokeObjectURL(photo.picked.url);
  }
}
