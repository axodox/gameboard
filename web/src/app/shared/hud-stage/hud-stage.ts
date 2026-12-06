import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';

/** The size the big screen pages are laid out for. */
export const hudWidth = 1920;
export const hudHeight = 1080;

/** 1rem on the reference screen, in px. */
const remPx = 16;

/** `min(width / 1920, height / 1080)`: the scale which fits the reference layout on a screen of this size. */
export function hudScale(width: number, height: number): number {
  return Math.min(width / hudWidth, height / hudHeight);
}

/**
 * The big screen pages scale as a whole, like a game HUD: they are laid out for 1920 × 1080 and sized in rem, and
 * while the stage is on the page 1rem is 16 px times the scale (`hudScale`), so the page looks the same on a laptop
 * and on a 4K TV. The stage fills the whole window: other aspect ratios are not letterboxed, the extra width or
 * height goes to the layout (`--hud-width` and `--hud-height` are the window in reference rem, at least
 * 120rem × 67.5rem), and as the scale follows the smaller side, nothing is cut off.
 */
@Component({
  selector: 'app-hud-stage',
  host: {
    '(window:resize)': 'measure()',
    '[style.--hud-scale]': 'scale()',
    '[style.--hud-width]': 'rem().width + "rem"',
    '[style.--hud-height]': 'rem().height + "rem"',
  },
  template: '<ng-content />',
  styles: `
    :host {
      position: fixed;
      inset: 0;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HudStage {
  private readonly window = inject(DOCUMENT).defaultView!;
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly viewport = signal({ width: hudWidth, height: hudHeight });

  /** The current scale of the layout. */
  readonly scale = computed(() => hudScale(this.viewport().width, this.viewport().height));
  /** The window in reference px (at least 1920 × 1080). */
  readonly size = computed(() => ({
    width: this.viewport().width / this.scale(),
    height: this.viewport().height / this.scale(),
  }));

  /** The window in reference rem (at least 120 × 67.5): the room the pages lay out their content in. */
  readonly rem = computed(() => ({
    width: this.size().width / remPx,
    height: this.size().height / remPx,
  }));

  constructor() {
    this.measure();
    inject(DestroyRef).onDestroy(() => this.root.style.removeProperty('font-size'));
  }

  protected measure(): void {
    // A window can be 0 high for a moment (minimized): keep the last size instead of a scale of 0
    const { innerWidth: width, innerHeight: height } = this.window;
    if (width <= 0 || height <= 0) return;
    this.viewport.set({ width, height });
    this.root.style.fontSize = `${remPx * this.scale()}px`;
  }
}
