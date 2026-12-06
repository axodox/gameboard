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

/**
 * The page zoom the big screen follows. Above 125 % the room left on a 16:9 screen (below 96 × 54 rem) no longer
 * holds the pages: the scoreboard's header, the panels and the members would overlap or be cut off. Below 50 % the
 * pages are small islands in empty room. A zoom beyond these looks like the limit.
 */
export const minZoom = 0.5;
export const maxZoom = 1.25;

/**
 * The display scales of the operating systems (100 % to 500 % in steps of 25 %): `devicePixelRatio` is the display
 * scale times the page zoom.
 */
const displayScales = Array.from({ length: 17 }, (_, index) => 1 + index / 4);

/** A window is up to 2 % larger than its page in rounding and borders. */
const tolerance = 0.02;

/** The sizes of the window the page zoom is read from (the page's `window`, plain values in tests). */
export type WindowMetrics = Pick<
  Window,
  'innerWidth' | 'innerHeight' | 'outerWidth' | 'outerHeight' | 'devicePixelRatio'
>;

/** `min(width / 1920, height / 1080)`: the scale which fits the reference layout on a screen of this size. */
export function hudScale(width: number, height: number): number {
  return Math.min(width / hudWidth, height / hudHeight);
}

/**
 * The page zoom of the browser (Ctrl + and −, Ctrl and the mouse wheel, the browser's menu), 1 when it cannot be told.
 * Chromium gives the inner size of the window in CSS px, which the zoom enlarges, and the outer size in device
 * independent px, which it does not; the outer size also holds the browser's own bars and panels (the tabs, a side
 * panel, the developer tools), so `outer / inner` is the zoom or more, whichever side has less of them. The zoom is
 * then read exactly from `devicePixelRatio`, the display scale times the zoom: it is the ratio of the smallest display
 * scale which leaves a zoom that the window allows. A window with only its borders gives the zoom whatever the display
 * scale, so 125 % on a display at 100 % is not taken for a page at 100 % on a display at 125 %; a side panel can
 * only be taken for a zoom on a display above 100 %, and only when it covers as much of the window as the zoom
 * would. Firefox measures the outer size in CSS px too, so its zoom cannot be told; a window without an outer size
 * (minimized, embedded) has none.
 */
export function pageZoom(window: WindowMetrics): number {
  const { innerWidth, innerHeight, outerWidth, outerHeight, devicePixelRatio } = window;
  if ('mozInnerScreenX' in window || !(outerWidth > 0 && outerHeight > 0)) return 1;
  const most = Math.min(outerWidth / innerWidth, outerHeight / innerHeight) * (1 + tolerance);
  const display = displayScales.find((scale) => devicePixelRatio / scale <= most);
  if (display === undefined) return 1;
  const zoom = devicePixelRatio / display;
  // A rounded ratio (1.0000000298 in Edge) is no zoom
  return Math.abs(zoom - 1) < tolerance ? 1 : zoom;
}

/** The page zoom the big screen follows: `pageZoom` within `minZoom` and `maxZoom`. */
export function hudZoom(window: WindowMetrics): number {
  return Math.min(maxZoom, Math.max(minZoom, pageZoom(window)));
}

/**
 * The big screen pages scale as a whole, like a game HUD: they are laid out for 1920 × 1080 and sized in rem, and
 * while the stage is on the page 1rem is 16 px times the scale, so the page looks the same on a laptop and on a 4K
 * TV. The scale fits the reference layout on the window as it would be at 100 % (`hudScale`) and follows the page
 * zoom of the browser (`hudZoom`): zooming in makes everything larger and leaves less room, which the pages reflow
 * into, zooming out the other way round. The stage fills the whole window: other aspect ratios are not letterboxed,
 * the extra width or height goes to the layout (`--hud-width` and `--hud-height` are the window in reference rem,
 * at least 120rem × 67.5rem at 100 %, that divided by the zoom otherwise), and as the scale follows the smaller side,
 * nothing is cut off.
 */
@Component({
  selector: 'app-hud-stage',
  host: {
    // A change of the zoom resizes the page too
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
  /** The window in CSS px and the page zoom it follows. */
  private readonly viewport = signal({ width: hudWidth, height: hudHeight, zoom: 1 });

  /** The page zoom the layout follows (`hudZoom`). */
  readonly zoom = computed(() => this.viewport().zoom);
  /**
   * The current scale of the layout: CSS px per reference px. `hudScale` is proportional to the size, so fitting the
   * window as it would be at 100 % (the CSS size times the zoom) and enlarging that by the zoom in CSS px is the same
   * as the CSS size's own fit times the zoom.
   */
  readonly scale = computed(
    () => hudScale(this.viewport().width, this.viewport().height) * this.zoom(),
  );
  /** The window in reference px (at least 1920 × 1080 at 100 %). */
  readonly size = computed(() => ({
    width: this.viewport().width / this.scale(),
    height: this.viewport().height / this.scale(),
  }));

  /** The window in reference rem: the room the pages lay out their content in (at least 120 × 67.5 at 100 %). */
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
    this.viewport.set({ width, height, zoom: hudZoom(this.window) });
    this.root.style.fontSize = `${remPx * this.scale()}px`;
  }
}
