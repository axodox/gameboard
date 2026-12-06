import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

let nextId = 0;

/**
 * A dialog of the desktop pages (games and events, editors) over a dimmed page: the title, the projected content,
 * the buttons (`actions` attribute) at the bottom right, and a note below them (`after`). Escape and a click outside close it (`closed`), except
 * while `busy` (its action runs). It is modal: the first field (or else the first button) takes the focus, Tab stays
 * inside it, and the focus goes back to what opened it when it closes.
 */
@Component({
  selector: 'app-admin-dialog',
  host: { '(document:keydown)': 'key($event)' },
  template: `
    <div class="backdrop" (click)="close()"></div>
    <section
      class="dialog"
      role="dialog"
      aria-modal="true"
      [attr.aria-labelledby]="titleId"
      [class.fill]="fill()"
      [style.width.px]="fill() ? null : width()"
    >
      <h2 class="num" [id]="titleId">{{ title() }}</h2>
      <ng-content />
      <div class="actions"><ng-content select="[actions]" /></div>
      <ng-content select="[after]" />
    </section>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(5, 7, 10, 0.7);
    }
    .dialog {
      position: fixed;
      z-index: 51;
      left: 50%;
      top: 50%;
      max-width: calc(100vw - 32px);
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
      transform: translate(-50%, -50%);
      padding: 28px;
      border-radius: 20px;
      background: var(--surface);
      border: 1px solid var(--surface-2);
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    /* A dialog with a whole editor in it (the rules of a match): the window, but a margin */
    .fill {
      inset: 24px;
      max-width: none;
      max-height: none;
      transform: none;
    }
    h2 {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 10px;
    }
    @media (max-width: 480px) {
      .dialog {
        padding: 20px;
      }
      .fill {
        inset: 8px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDialog {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);

  readonly title = input.required<string>();
  readonly width = input(480);
  /** Takes the window (but a margin) instead of `width`. */
  readonly fill = input(false);
  /** Its action runs: it cannot be closed meanwhile. */
  readonly busy = input(false);
  /** Escape, a click outside, or Cancel (the page closes it). */
  readonly closed = output<void>();

  protected readonly titleId = `admin-dialog-${++nextId}`;

  constructor() {
    const opener = this.document.activeElement as HTMLElement | null;
    afterNextRender(() => {
      const dialog = this.host.nativeElement.querySelector('.dialog')!;
      // Every dialog has at least its Cancel button
      (dialog.querySelector<HTMLElement>('input, textarea') ?? this.controls()[0]).focus();
    });
    inject(DestroyRef).onDestroy(() => opener?.focus());
  }

  protected close(): void {
    if (!this.busy()) this.closed.emit();
  }

  /** Escape closes; Tab and Shift+Tab go round the dialog's controls instead of reaching the page behind it. */
  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = this.controls();
    const active = this.document.activeElement;
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (this.host.nativeElement.contains(active) && active !== edge) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1)! : controls[0]).focus();
  }

  /** The controls which take the focus, in page order. */
  private controls(): HTMLElement[] {
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>(
        'button, input, textarea, select, a[href]',
      ),
    ).filter((control) => !(control as HTMLButtonElement).disabled);
  }
}
