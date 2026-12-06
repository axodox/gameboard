import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { EventView } from '../../core/api/models';
import { TranslatePipe } from '../../core/i18n/pipes';
import { JoinLinksDialog } from './join-links-dialog';

/**
 * The join links button of the big screen (every screen but the welcome screen, which shows the QR codes): a small,
 * quiet QR button in the top right corner, in the margin every screen keeps there, which opens `JoinLinksDialog` and
 * looks pressed while it is open. The focus comes back to the button when the dialog closes.
 */
@Component({
  selector: 'app-join-links',
  imports: [JoinLinksDialog, TranslatePipe],
  template: `
    <button
      #button
      type="button"
      class="show"
      [class.pressed]="open()"
      [attr.aria-label]="'screen.joinLinks.show' | t"
      [title]="'screen.joinLinks.title' | t"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      (click)="open.set(true)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <path d="M14 14h3v3h-3zM21 14v.01M14 21h.01M17.5 21H21v-3.5" />
      </svg>
    </button>
    @if (open()) {
      <app-join-links-dialog [view]="view()" (closed)="close()" />
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    /* 44 px on the reference screen, 8 px from the edges: inside the margin of every screen, above the effects */
    .show {
      position: absolute;
      top: 0.5rem;
      right: 0.5rem;
      z-index: 4;
      width: 2.75rem;
      height: 2.75rem;
      padding: 0;
      border-radius: 0.75rem;
      border: 1px solid rgba(58, 67, 87, 0.6);
      background: rgba(17, 21, 29, 0.55);
      color: var(--text-3);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .show:hover {
      color: var(--text-2);
    }
    .show.pressed {
      border-color: var(--text-4);
      background: var(--surface-2);
      color: var(--text);
    }
    svg {
      width: 1.375rem;
      height: 1.375rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JoinLinks {
  readonly view = input.required<EventView>();

  protected readonly open = signal(false);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  protected close(): void {
    this.open.set(false);
    this.button().nativeElement.focus();
  }
}
