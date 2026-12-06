import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { MemberView } from '../core/api/models';
import { lighten, withAlpha } from '../core/color/color';
import { SignedPipe } from '../core/i18n/pipes';
import { initial } from '../shared/avatar/avatar';
import { AvatarEffect, AvatarLook, EffectAvatars } from './effects/effect-avatars';

/**
 * A member on the big screen, sized in rem so it scales with the HUD: the round picture (photo or initial) in a pale
 * ring of the team color with a glow, the score of the match in a small pill overlapping the bottom of the ring
 * (only above zero), the name, and on the scoreboard the role tags ("Playing → spy"). The halo, the flames and the
 * spy fog (`effect`) are drawn by the effects of the screen, which follow the ring (`EffectAvatars`).
 */
@Component({
  selector: 'app-screen-member',
  imports: [SignedPipe],
  host: { '[class.off]': '!member().isActive' },
  template: `
    <div class="picture">
      <span
        #avatar
        class="ring num"
        [class.spy]="spy()"
        [style.border-color]="ring()"
        [style.border-width]="playing() ? '0.25rem' : '0.1875rem'"
        [style.box-shadow]="glow()"
      >
        @if (member().photo; as photo) {
          <img [src]="photo" alt="" draggable="false" />
        } @else {
          {{ letter() }}
        }
      </span>
      @if (score() > 0) {
        <span class="pill num" [style.border-color]="pillBorder()" [style.color]="pillColor()">{{
          score() | signed
        }}</span>
      }
    </div>
    <span class="name">{{ member().name }}</span>
    @if (tagLine()) {
      <span class="tags">
        <span [style.color]="tagColor()">{{ tag() }}</span>
        <span class="next">{{ nextTag() }}</span>
      </span>
    }
  `,
  styles: `
    :host {
      width: 6.5rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.3125rem;
    }
    /* Its parts, not the member as a whole: that would hold the name below the flames in front */
    :host(.off) > * {
      opacity: 0.35;
    }
    .picture {
      position: relative;
      width: 6.5rem;
      height: 5.75rem;
    }
    .ring {
      position: absolute;
      left: 0.875rem;
      top: 0.125rem;
      width: 4.75rem;
      height: 4.75rem;
      overflow: hidden;
      border-radius: 50%;
      border-style: solid;
      background: var(--surface-2);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.625rem;
      font-weight: 700;
    }
    .ring.spy {
      filter: blur(0.05rem) saturate(0.6);
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .pill {
      position: absolute;
      left: 50%;
      top: 4rem;
      transform: translateX(-50%);
      height: 1.75rem;
      line-height: 1.5rem;
      padding: 0 0.6875rem;
      border-radius: 0.875rem;
      border: 0.09375rem solid;
      background: rgba(11, 14, 20, 0.88);
      box-shadow: 0 0.125rem 0.5rem rgba(0, 0, 0, 0.6);
      font-size: 1.25rem;
      font-weight: 700;
      white-space: nowrap;
    }
    /* Above the flames in front, with a dark halo against the fire behind (where no panel holds them below) */
    .name,
    .tags {
      position: relative;
      z-index: 3;
      text-shadow:
        0 0 0.25rem rgba(5, 7, 10, 0.95),
        0 0 0.75rem rgba(5, 7, 10, 0.85);
    }
    /* As wide as the member: a cut name ends with "…" before the next member's */
    .name {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 1.0625rem;
      font-weight: 500;
    }
    .tags {
      height: 0.9375rem;
      display: flex;
      gap: 0.3125rem;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .next {
      color: #b8c4d9;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenMember {
  readonly member = input.required<MemberView>();
  readonly color = input.required<string>();
  /** The member's score in the match, shown in the pill when above zero. */
  readonly score = input(0);
  /** The member plays this hot seat round (a bright ring). */
  readonly playing = input(false);
  /** The member spies on the other team (blurred and desaturated). */
  readonly spy = input(false);
  /** How strongly the ring glows, 0 to 1 (e.g. the member's score against the best score of the match). */
  readonly heat = input(0.5);
  /** A pale ring with a soft glow (the teams which did not win, on the final results). */
  readonly dim = input(false);
  /** Shows the line of the role tags (the scoreboard), so the members of a row stay aligned. */
  readonly tagLine = input(false);
  readonly tag = input('');
  readonly nextTag = input('');
  readonly tagColor = input('var(--text-3)');
  /** How the effects show the avatar (a member switched off gets none). */
  readonly effect = input<AvatarEffect>('none');

  private readonly ringElement = viewChild.required<ElementRef<HTMLElement>>('avatar');

  /** What the effects draw around the ring, null for nothing. */
  readonly look = computed<AvatarLook | null>(() => {
    const member = this.member();
    if (this.effect() === 'none' || !member.isActive) return null;
    return {
      key: member.id,
      color: this.color(),
      heat: Math.min(1, Math.max(0, this.heat())),
      burning: this.effect() === 'burn',
      spy: this.spy(),
    };
  });

  protected readonly letter = computed(() => initial(this.member().name));

  protected readonly ring = computed(() => {
    if (!this.member().isActive) return 'var(--line)';
    if (this.playing()) return '#FFF4E8';
    return lighten(this.color(), this.dim() ? 0.3 : 0.6);
  });
  protected readonly glow = computed(() => {
    const color = this.color();
    if (!this.member().isActive) return 'none';
    if (this.dim()) return `0 0 1.125rem ${withAlpha(color, 0.25)}`;
    const blur = 0.5 + Math.min(1, Math.max(0, this.heat()));
    return (
      `0 0 0 0.0625rem ${withAlpha(color, 0.6)}, 0 0 ${blur}rem ${withAlpha(color, 0.75)}, ` +
      `inset 0 0 0.625rem ${withAlpha(color, 0.5)}`
    );
  });
  protected readonly pillBorder = computed(() => withAlpha(this.color(), 0.7));
  protected readonly pillColor = computed(() => lighten(this.color(), 0.25));

  constructor() {
    const remove = inject(EffectAvatars).add({
      ring: () => this.ringElement().nativeElement,
      look: this.look,
    });
    inject(DestroyRef).onDestroy(remove);
  }
}
