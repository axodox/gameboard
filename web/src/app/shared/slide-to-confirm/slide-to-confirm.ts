import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';

/** How far the knob must be dragged (of the whole way) for the slide to count when it is let go. */
export const confirmThreshold = 0.9;

/** One arrow key moves the knob this much of the way. */
const keyStep = 0.25;

/**
 * Slide to confirm: actions which greatly change the game (approving claims, ending a match, saving a draft, …)
 * are confirmed by dragging the knob to the other end, so a stray tap does nothing. Letting go before the end
 * sends the knob back.
 *
 * A completed slide sets `done` (two-way bindable, `[(done)]`), and the knob stays at the end, so a second slide
 * cannot happen while the action runs (`busy` says it is being sent meanwhile); setting `done` back to false (e.g.
 * after an error) returns the knob. A slider disabled while it is dragged (the data behind it changed) goes back.
 * `direction` is `left` for the reject slider of claims. Keyboard: arrow keys move the knob, End completes it.
 */
@Component({
  selector: 'app-slide-to-confirm',
  imports: [TranslatePipe],
  host: {
    '[class.left]': "direction() === 'left'",
    '[class.disabled]': 'disabled()',
    '[style.--slide-color]': 'color()',
    '[style.--slide-tint]': 'tint()',
  },
  template: `
    <div class="track" #track>
      <div class="fill" [style.width]="fillWidth()"></div>
      <span class="text">{{
        done() ? ((busy() ? 'slide.busy' : 'slide.done') | t) : label()
      }}</span>
      <span
        class="knob"
        role="slider"
        [attr.tabindex]="disabled() || done() ? -1 : 0"
        [attr.aria-label]="label()"
        aria-valuemin="0"
        aria-valuemax="100"
        [attr.aria-valuenow]="percent()"
        [attr.aria-disabled]="disabled() || done()"
        [class.dragging]="dragging()"
        [style.transform]="knobTransform()"
        (pointerdown)="grab($event)"
        (pointermove)="drag($event)"
        (pointerup)="release($event)"
        (pointercancel)="cancel()"
        (lostpointercapture)="cancel()"
        (keydown)="key($event)"
      >
        @if (done() && busy()) {
          <span class="spinner" aria-hidden="true"></span>
        } @else if (done()) {
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>
        } @else {
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"></path></svg>
        }
      </span>
    </div>
  `,
  styles: `
    :host {
      display: block;
      /* The knob's distance from the border of the track, and its size */
      --slide-gap: 3px;
      --slide-knob: 48px;
    }
    .track {
      position: relative;
      height: 56px;
      border-radius: 28px;
      background: var(--bg);
      border: 1px solid var(--line);
      overflow: hidden;
      container-type: inline-size;
      user-select: none;
      -webkit-user-select: none;
    }
    .fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      background: var(--slide-tint);
    }
    .text {
      position: absolute;
      inset: 0;
      padding: 0 60px;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-2);
      pointer-events: none;
    }
    .knob {
      position: absolute;
      top: var(--slide-gap);
      left: var(--slide-gap);
      width: var(--slide-knob);
      height: var(--slide-knob);
      border-radius: 50%;
      background: var(--slide-color);
      color: var(--bg);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      touch-action: none;
      transition: transform 0.25s ease;
    }
    .spinner {
      width: 22px;
      height: 22px;
      border-width: 3px;
      border-color: rgba(5, 7, 10, 0.25);
      border-top-color: var(--bg);
    }
    .knob.dragging {
      cursor: grabbing;
      transition: none;
    }
    svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    :host(.left) .fill {
      left: auto;
      right: 0;
    }
    :host(.left) .knob {
      left: auto;
      right: var(--slide-gap);
    }
    :host(.left) svg {
      transform: scaleX(-1);
    }
    :host(.disabled) .knob {
      background: var(--surface-2);
      color: var(--text-4);
      cursor: default;
    }
    :host(.disabled) .text {
      color: var(--text-4);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SlideToConfirm {
  /** What sliding does, e.g. "Slide to approve". */
  readonly label = input.required<string>();
  readonly color = input('var(--text)');
  /** The color of the track behind the knob. */
  readonly tint = input('rgba(242, 244, 248, 0.12)');
  readonly direction = input<'right' | 'left'>('right');
  readonly disabled = input(false);
  /** The confirmed action is being sent: the completed slider says so instead of "Confirmed". */
  readonly busy = input(false);
  /** Set when the slide completed; set it back to false to return the knob. */
  readonly done = model(false);

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  /** How far the knob is while dragged, 0 to 1. */
  private readonly position = signal(0);
  protected readonly dragging = signal(false);
  private grabbedAt = 0;
  private travel = 0;

  /** Where the knob is: at the end once done, back at the start when let go too early. */
  private readonly shown = computed(() => (this.done() ? 1 : this.position()));
  protected readonly percent = computed(() => Math.round(this.shown() * 100));
  private readonly sign = computed(() => (this.direction() === 'left' ? -1 : 1));
  protected readonly knobTransform = computed(
    () =>
      `translateX(calc(${this.sign() * this.shown()} * (100cqw - var(--slide-knob) - 2 * var(--slide-gap))))`,
  );
  protected readonly fillWidth = computed(
    () =>
      `calc(${this.shown()} * (100% - var(--slide-knob) - 2 * var(--slide-gap)) + var(--slide-knob) + 2 * var(--slide-gap))`,
  );

  protected grab(event: PointerEvent): void {
    if (this.disabled() || this.done() || event.button !== 0) return;
    const knob = event.currentTarget as HTMLElement;
    knob.setPointerCapture(event.pointerId);
    // The way the knob can go: the track without the knob and its gaps on both sides. The gap is the knob's
    // distance from the nearer end of the track (a left slider's knob starts at the right end).
    const width = this.track().nativeElement.clientWidth;
    const gap = Math.min(knob.offsetLeft, width - knob.offsetLeft - knob.offsetWidth);
    this.travel = width - knob.offsetWidth - 2 * gap;
    this.grabbedAt = event.clientX;
    this.dragging.set(true);
  }

  protected drag(event: PointerEvent): void {
    if (!this.dragging()) return;
    if (this.disabled()) {
      this.cancel();
      return;
    }
    const moved = ((event.clientX - this.grabbedAt) * this.sign()) / Math.max(this.travel, 1);
    this.position.set(Math.min(1, Math.max(0, moved)));
  }

  protected release(event: PointerEvent): void {
    this.drag(event);
    // Still dragging unless the slider was disabled meanwhile (then the knob went back)
    if (!this.dragging()) return;
    this.dragging.set(false);
    this.settle();
  }

  /** The browser took the pointer (e.g. it started scrolling): the knob goes back. */
  protected cancel(): void {
    if (!this.dragging()) return;
    this.dragging.set(false);
    this.position.set(0);
  }

  protected key(event: KeyboardEvent): void {
    if (this.disabled() || this.done()) return;
    // The arrow keys follow the direction of the slide
    const forward = this.direction() === 'left' ? 'ArrowLeft' : 'ArrowRight';
    const back = this.direction() === 'left' ? 'ArrowRight' : 'ArrowLeft';
    if (event.key === forward || event.key === 'ArrowUp')
      this.position.update((p) => Math.min(1, p + keyStep));
    else if (event.key === back || event.key === 'ArrowDown')
      this.position.update((p) => Math.max(0, p - keyStep));
    else if (event.key === 'End') this.position.set(1);
    else if (event.key === 'Home') this.position.set(0);
    else return;
    event.preventDefault();
    if (this.position() === 1) this.settle();
  }

  /**
   * Returns the knob to the start, e.g. after the confirmed action failed. Use it instead of setting `done` back
   * through the binding when `done` may have gone true and false again before the next change detection, which
   * the binding would not notice.
   */
  reset(): void {
    this.done.set(false);
    this.position.set(0);
  }

  /** Completes the slide when the knob is far enough, else sends it back. */
  private settle(): void {
    if (this.position() >= confirmThreshold) this.done.set(true);
    this.position.set(0);
  }
}
