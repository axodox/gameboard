import { DOCUMENT } from '@angular/common';
import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** Seconds the list rests at the top and at the bottom. */
export const holdSeconds = 3;
/** How fast the list glides, in rem per second: slow enough to read the rows as they pass. */
export const glideRemPerSecond = 2;
/**
 * With reduced motion the list jumps instead of gliding, at most this share of its visible height at a time, so every
 * row is shown whole at some point (rows are much smaller than the rest of the list).
 */
export const jumpShare = 0.75;

/**
 * Scrolls a list which does not fit by itself, for screens nobody touches: it rests at the top, glides down until its
 * last row is visible, rests there and glides back up, again and again. A list which fits does not move.
 *
 * The element with the directive is the visible part (it clips: `overflow: hidden`), its first child the track which
 * moves. Both are watched for size changes (the window, smaller rows, rows which appear): the scrolling starts again
 * from the top whenever the part which does not fit changes. On a device which asks for reduced motion the track
 * jumps (a page at a time) instead of gliding: it still moves, as otherwise the last rows would never be seen.
 */
@Directive({ selector: '[appAutoScroll]' })
export class AutoScroll {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private animation: Animation | null = null;
  /** How far the track goes (px): how much of it does not fit. */
  private distance = 0;

  constructor() {
    const observer = new ResizeObserver(() => this.measure());
    // The track is part of the template around the directive: it is there once rendered
    afterNextRender(() => {
      observer.observe(this.host);
      observer.observe(this.track());
    });
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      this.animation?.cancel();
    });
  }

  private track(): HTMLElement {
    return this.host.firstElementChild as HTMLElement;
  }

  private measure(): void {
    const track = this.track();
    // The layout sizes ignore the track's own movement
    const distance = Math.max(0, track.offsetHeight - this.host.clientHeight);
    if (distance === this.distance) return;
    this.distance = distance;
    this.animation?.cancel();
    this.animation = null;
    if (distance === 0) return;

    const window = this.document.defaultView!;
    const remPx = parseFloat(window.getComputedStyle(this.document.documentElement).fontSize);
    const glide = distance / remPx / glideRemPerSecond;
    const total = 2 * (holdSeconds + glide);
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const easing = calm
      ? `steps(${Math.ceil(distance / Math.max(1, this.host.clientHeight * jumpShare))}, end)`
      : 'ease-in-out';
    const top = 'translateY(0)';
    const bottom = `translateY(${-distance}px)`;
    // Rest at the top, glide down, rest at the bottom, glide up (an easing applies until the next keyframe)
    this.animation = track.animate(
      [
        { offset: 0, transform: top },
        { offset: holdSeconds / total, transform: top, easing },
        { offset: (holdSeconds + glide) / total, transform: bottom },
        { offset: (2 * holdSeconds + glide) / total, transform: bottom, easing },
        { offset: 1, transform: top },
      ],
      { duration: total * 1000, iterations: Infinity },
    );
  }
}
