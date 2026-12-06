import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The dotted grip of a row which is dragged to reorder its list: put it on the row's handle button, together with
 * `cdkDragHandle`, the classes `grip handle` (admin.css) and an aria-label saying what it moves. The arrow keys on the
 * handle move the row too (`moveByKey`).
 */
@Component({
  selector: 'button[appDragGrip]',
  template: `
    <svg aria-hidden="true" viewBox="0 0 12 20">
      <circle cx="3" cy="4" r="1.6"></circle>
      <circle cx="9" cy="4" r="1.6"></circle>
      <circle cx="3" cy="10" r="1.6"></circle>
      <circle cx="9" cy="10" r="1.6"></circle>
      <circle cx="3" cy="16" r="1.6"></circle>
      <circle cx="9" cy="16" r="1.6"></circle>
    </svg>
  `,
  styles: `
    :host {
      cursor: grab;
    }
    svg {
      width: 12px;
      height: 20px;
      fill: currentColor;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DragGrip {}
