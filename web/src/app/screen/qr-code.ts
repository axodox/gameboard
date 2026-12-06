import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import qrcode from 'qrcode-generator';

/** A QR code as an SVG path: one unit per module, `size` modules wide, without the quiet zone. */
export interface QrShape {
  readonly size: number;
  readonly path: string;
}

/** Encodes `text` (medium error correction, the smallest version that fits) as the path of its dark modules. */
export function qrShape(text: string): QrShape {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = '';
  for (let row = 0; row < size; row++) {
    // One rectangle per run of dark modules keeps the path short
    for (let column = 0; column < size;) {
      if (!qr.isDark(row, column)) {
        column++;
        continue;
      }
      const start = column;
      while (column < size && qr.isDark(row, column)) column++;
      path += `M${start} ${row}h${column - start}v1h${start - column}z`;
    }
  }
  return { size, path };
}

/**
 * A QR code of a link, drawn as SVG (sharp at any scale of the HUD), dark on a light card with the quiet zone
 * phones need around it. The link is also in its `data-link` attribute, for the end to end tests which open it on
 * their phones (a test cannot scan the code).
 */
@Component({
  selector: 'app-qr-code',
  host: { role: 'img', '[attr.aria-label]': 'label()', '[attr.data-link]': 'text()' },
  template: `
    <svg [attr.viewBox]="viewBox()" shape-rendering="crispEdges" aria-hidden="true">
      <path [attr.d]="shape().path" />
    </svg>
  `,
  styles: `
    :host {
      display: block;
      padding: 0.25rem;
      border-radius: 1rem;
      background: var(--text);
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    path {
      fill: var(--bg);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QrCode {
  readonly text = input.required<string>();
  /** What the code is for, for screen readers. */
  readonly label = input.required<string>();

  protected readonly shape = computed(() => qrShape(this.text()));
  /** The code with a quiet zone of two modules, so phones find its edges. */
  protected readonly viewBox = computed(
    () => `-2 -2 ${this.shape().size + 4} ${this.shape().size + 4}`,
  );
}
