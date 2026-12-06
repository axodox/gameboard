import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { withAlpha } from '../../core/color/color';
import { EventView } from '../../core/api/models';
import { glowStrengths, ScreenKind } from '../screen-state';

/** A side of the gradient: its color (`#RRGGBB`) and how strongly it glows (0 to 1, the screen's side glow). */
export interface AmbientSide {
  readonly color: string;
  readonly strength: number;
}

/**
 * The color of a side without a team (the event start before the teams join): a cool slate of the app's palette, so
 * the screen still moves without claiming a team's color.
 */
export const idleColor = '#6F82A8';

/** The strength of the glows before the screen knows the event (it shows nothing else yet). */
const waitingStrength = 0.2;

/**
 * The sides of the gradient on a screen of the event: each team's color (`idleColor` for a side without a team) with
 * the strength of the screen's side glow (`glowStrengths`: the winner's side brighter on the match end and the results).
 */
export function ambientSides(
  kind: ScreenKind | null,
  view: EventView | null,
): [AmbientSide, AmbientSide] {
  const strengths = kind && view ? glowStrengths(kind, view) : [waitingStrength, waitingStrength];
  return [0, 1].map((index) => ({
    color: view?.teams[index]?.color ?? idleColor,
    strength: strengths[index],
  })) as [AmbientSide, AmbientSide];
}

/**
 * The calm background of the big screen when the particle effects are not drawn (no renderer works, or they are
 * switched off): a few large, soft radial glows in each side's color drifting slowly over the screens' side glow,
 * behind the content. CSS only (transforms the compositor animates, no script per frame), so it costs nothing on a
 * weak laptop; with reduced motion it stands still. The right side is the left one mirrored, with its own timing.
 */
@Component({
  selector: 'app-ambient-gradient',
  template: `
    @for (side of sides(); track $index) {
      <div
        class="side"
        [class.right]="$index === 1"
        [style.--glow]="side.glow"
        [style.--soft]="side.soft"
      >
        <span class="glow a"></span>
        <span class="glow b"></span>
        <span class="glow c"></span>
      </div>
    }
  `,
  styleUrl: './ambient-gradient.css',
  host: { 'aria-hidden': 'true' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AmbientGradient {
  readonly left = input.required<AmbientSide>();
  readonly right = input.required<AmbientSide>();

  /** Each side's colors at the center of its glows: the large ones, and the smaller, paler ones over them. */
  protected readonly sides = computed(() =>
    [this.left(), this.right()].map(({ color, strength }) => ({
      glow: withAlpha(color, round(strength * 0.7)),
      soft: withAlpha(color, round(strength * 0.45)),
    })),
  );
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
