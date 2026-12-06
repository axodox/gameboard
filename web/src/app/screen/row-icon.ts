import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BreakdownRow } from './breakdown';

/**
 * The round icon of a breakdown row: a check for a reached objective, a cross for a claim not decided yet, + or − for
 * actions. Actions and reached objectives are tinted with the team color (`--team`, `--team-soft` of the panel).
 */
@Component({
  selector: 'app-row-icon',
  host: { 'aria-hidden': 'true', '[class]': 'icon()' },
  template: `
    @switch (icon()) {
      @case ('check') {
        <svg viewBox="0 0 24 24" class="check"><path d="M5 12l5 5L20 7" /></svg>
      }
      @case ('cross') {
        <svg viewBox="0 0 24 24" class="cross"><path d="M6 6l12 12M18 6L6 18" /></svg>
      }
      @case ('plus') {
        +
      }
      @default {
        −
      }
    }
  `,
  styles: `
    :host {
      flex: none;
      width: 1.875rem;
      height: 1.875rem;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.25rem;
      font-weight: 700;
      background: var(--team-soft);
      color: var(--team);
    }
    :host(.minus) {
      background: rgba(255, 143, 163, 0.14);
      color: var(--pink);
    }
    :host(.cross) {
      background: rgba(107, 116, 135, 0.16);
      color: #8a93a6;
    }
    svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 3;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .check {
      width: 1rem;
      height: 1rem;
    }
    .cross {
      width: 0.875rem;
      height: 0.875rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RowIcon {
  readonly icon = input.required<BreakdownRow['icon']>();
}
