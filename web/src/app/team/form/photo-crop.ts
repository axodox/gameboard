import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';
import { Crop, fitCrop, maxZoom, PickedImage, scaledSize } from './photos';

/** The diameter of the crop circle on the screen, in px. */
export const circlePx = 216;

/**
 * Crops a photo into the circle of the avatars: one finger (or the mouse) moves the photo, two fingers or the slider
 * zoom it. The photo always covers the whole circle.
 */
@Component({
  selector: 'app-photo-crop',
  imports: [TranslatePipe],
  template: `
    <div
      class="frame"
      (pointerdown)="down($event)"
      (pointermove)="move($event)"
      (pointerup)="up($event)"
      (pointercancel)="up($event)"
    >
      <img
        [src]="picked().url"
        alt=""
        draggable="false"
        [style.width.px]="size().width * circle"
        [style.height.px]="size().height * circle"
        [style.transform]="transform()"
      />
      <div class="mask" aria-hidden="true"></div>
      <div class="ring" aria-hidden="true"></div>
    </div>
    <span class="hint">{{ 'member.cropHint' | t }}</span>
    <label class="zoom">
      <span>{{ 'member.zoom' | t }}</span>
      <input
        type="range"
        min="100"
        [max]="maxZoom * 100"
        [value]="crop().zoom * 100"
        (input)="zoomTo($event)"
      />
    </label>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      width: 100%;
    }
    .frame {
      position: relative;
      width: 100%;
      max-width: 300px;
      height: 232px;
      border-radius: 18px;
      overflow: hidden;
      background: var(--surface);
      touch-action: none;
      cursor: grab;
      user-select: none;
    }
    img {
      position: absolute;
      left: 50%;
      top: 50%;
      max-width: none;
      pointer-events: none;
    }
    .mask {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at 50% 50%, transparent 108px, rgba(11, 14, 20, 0.72) 109px);
    }
    .ring {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 216px;
      height: 216px;
      margin: -108px 0 0 -108px;
      border-radius: 50%;
      border: 2px solid var(--text);
    }
    .hint {
      font-size: 13px;
      color: var(--text-3);
      text-align: center;
    }
    .zoom {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      font-size: 13px;
      color: var(--text-2);
    }
    input {
      flex: 1;
      accent-color: var(--accent, var(--text));
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoCrop {
  readonly picked = input.required<PickedImage>();
  readonly crop = model.required<Crop>();

  protected readonly circle = circlePx;
  protected readonly maxZoom = maxZoom;
  protected readonly size = computed(() => scaledSize(this.picked(), this.crop().zoom));
  protected readonly transform = computed(() => {
    const { x, y } = this.crop();
    return `translate(calc(-50% + ${x * circlePx}px), calc(-50% + ${y * circlePx}px))`;
  });

  /** The fingers (or the mouse) on the photo, where they were last. */
  private readonly pointers = new Map<number, { x: number; y: number }>();

  protected down(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  protected move(event: PointerEvent): void {
    const last = this.pointers.get(event.pointerId);
    if (!last) return;
    const crop = this.crop();
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      // Pinch: the zoom follows the distance between the fingers
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      this.set({ ...crop, zoom: (crop.zoom * after) / Math.max(before, 1) });
    } else {
      this.set({
        ...crop,
        x: crop.x + (event.clientX - last.x) / circlePx,
        y: crop.y + (event.clientY - last.y) / circlePx,
      });
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  protected up(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
  }

  protected zoomTo(event: Event): void {
    this.set({ ...this.crop(), zoom: Number((event.target as HTMLInputElement).value) / 100 });
  }

  private set(crop: Crop): void {
    this.crop.set(fitCrop(this.picked(), crop));
  }
}
