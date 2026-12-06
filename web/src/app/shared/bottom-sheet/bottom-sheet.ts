import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

/**
 * A bottom sheet of choices on the phones (the agenda editor's match options and game list): the content slides up
 * over a dimmed page. A tap outside it or Escape closes it (`closed`), and it takes the focus when it opens, so the
 * keyboard and a screen reader start in it.
 *
 * ```html
 * @if (open()) {
 *   <app-bottom-sheet [label]="'Add match'" (closed)="open.set(false)">…</app-bottom-sheet>
 * }
 * ```
 */
@Component({
  selector: 'app-bottom-sheet',
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="label()">
      <ng-content />
    </section>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(5, 7, 10, 0.6);
    }
    .sheet {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 51;
      max-width: 520px;
      max-height: 85dvh;
      overflow-y: auto;
      margin: 0 auto;
      padding: 20px 16px max(24px, env(safe-area-inset-bottom));
      border-radius: 24px 24px 0 0;
      border-top: 1px solid var(--surface-2);
      background: var(--surface);
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
      gap: 12px;
      animation: rise 0.2s ease-out;
    }
    @keyframes rise {
      from {
        transform: translateY(100%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomSheet {
  /** The name of the sheet for screen readers. */
  readonly label = input.required<string>();
  readonly closed = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    afterNextRender(() => this.host.querySelector<HTMLElement>('.sheet button')?.focus());
  }
}
