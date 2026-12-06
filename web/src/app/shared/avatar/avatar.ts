import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { lighten } from '../../core/color/color';

/** The initial shown for a member without a photo: the first letter of the name. */
export function initial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
}

/**
 * A member's round picture: the photo, or the initial without one, in a ring of the lightened team color. A member
 * who is switched off is greyed out.
 */
@Component({
  selector: 'app-avatar',
  host: {
    'aria-hidden': 'true',
    '[class.off]': 'off()',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.font-size.px]': 'size() * 0.4',
    '[style.border-color]': 'ring()',
    '[style.box-shadow]': 'glow() ? "0 0 18px " + glow() : null',
  },
  template: `
    @if (photo(); as photo) {
      <img [src]="photo" alt="" draggable="false" />
    } @else {
      <span class="num">{{ letter() }}</span>
    }
  `,
  styles: `
    :host {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      border-radius: 50%;
      border: 2px solid;
      background: var(--surface-2);
      font-weight: 700;
      color: var(--text);
    }
    :host(.off) {
      opacity: 0.5;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Avatar {
  readonly name = input.required<string>();
  /** The photo's address (or data URL), null for the initial. */
  readonly photo = input<string | null>(null);
  /** The team color; the ring is a pale version of it. */
  readonly color = input.required<string>();
  /** The diameter in px. */
  readonly size = input(40);
  readonly off = input(false);
  /** A glow around the picture (e.g. the current player), as a CSS color. */
  readonly glow = input<string | null>(null);

  protected readonly letter = computed(() => initial(this.name()));
  protected readonly ring = computed(() => (this.off() ? 'var(--line)' : lighten(this.color(), 0.6)));
}
