import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/pipes';
import { Avatar } from '../../shared/avatar/avatar';
import { DraftMember } from './team-draft';

/** A member row of the team form. */
export interface MemberRow {
  readonly member: DraftMember;
  /** The second line: "No photo", "Playing now", "Switched off", … */
  readonly note: string;
  /** Name and photo can still be changed. */
  readonly editable: boolean;
}

/** A move in the hot seat order. */
export interface MemberMove {
  readonly from: number;
  readonly to: number;
}

/**
 * The members of the team form in hot seat order: dragged by their handle to reorder them (or moved with the arrow
 * keys on the handle), the pencil opens the member editor, and the switch turns a member on or off.
 */
@Component({
  selector: 'app-member-list',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, Avatar, TranslatePipe],
  template: `
    <div
      cdkDropList
      cdkDropListLockAxis="y"
      [cdkDropListDisabled]="!canReorder()"
      (cdkDropListDropped)="dropped($event)"
      class="list"
    >
      @for (row of rows(); track row.member.id; let index = $index) {
        <div class="row" cdkDrag [class.locked]="!canReorder()">
          @if (canReorder()) {
            <button
              type="button"
              class="handle"
              cdkDragHandle
              [attr.aria-label]="'teamForm.drag' | t: { name: row.member.name }"
              (keydown)="key($event, index)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <circle cx="9" cy="6" r="1.6"></circle>
                <circle cx="15" cy="6" r="1.6"></circle>
                <circle cx="9" cy="12" r="1.6"></circle>
                <circle cx="15" cy="12" r="1.6"></circle>
                <circle cx="9" cy="18" r="1.6"></circle>
                <circle cx="15" cy="18" r="1.6"></circle>
              </svg>
            </button>
          }
          <app-avatar
            [name]="row.member.name"
            [photo]="row.member.photoConsent ? row.member.photo : null"
            [color]="color()"
            [off]="!row.member.isActive"
          />
          <span class="texts" [class.off]="!row.member.isActive">
            <span class="name">{{ row.member.name }}</span>
            <span class="note">{{ row.note }}</span>
          </span>
          @if (row.editable) {
            <button
              type="button"
              class="edit"
              [attr.aria-label]="'teamForm.edit' | t: { name: row.member.name }"
              (click)="edit.emit(row.member.id)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"></path></svg>
            </button>
          }
          @if (canSwitch()) {
            <label class="switch" [style.--on]="color()">
              <input
                type="checkbox"
                role="switch"
                [checked]="row.member.isActive"
                [attr.aria-label]="'teamForm.active' | t: { name: row.member.name }"
                (change)="toggle.emit(row.member.id)"
              />
              <span aria-hidden="true"></span>
            </label>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 56px;
      padding: 6px 6px 6px 4px;
      border-radius: 14px;
      background: var(--surface);
    }
    .row.locked {
      padding-left: 10px;
    }
    .cdk-drag-preview {
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    }
    .cdk-drag-placeholder {
      opacity: 0.3;
    }
    .cdk-drag-animating,
    .list.cdk-drop-list-dragging .row:not(.cdk-drag-placeholder) {
      transition: transform 0.2s ease;
    }
    button {
      flex: none;
      border: none;
      background: transparent;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .handle {
      width: 28px;
      height: 44px;
      color: var(--text-4);
      cursor: grab;
      touch-action: none;
    }
    .handle svg {
      width: 16px;
      height: 16px;
      fill: currentColor;
    }
    .texts {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      overflow-wrap: anywhere;
    }
    .texts.off {
      opacity: 0.5;
    }
    .name {
      font-size: 16px;
      font-weight: 500;
    }
    .note {
      font-size: 12px;
      color: var(--text-3);
    }
    .edit {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      color: var(--text-2);
    }
    .edit svg {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linejoin: round;
    }
    .switch {
      position: relative;
      flex: none;
      width: 56px;
      height: 44px;
      display: flex;
      align-items: center;
      cursor: pointer;
    }
    .switch input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    .switch span {
      position: relative;
      /* The track only shows the state: taps go to the input below */
      pointer-events: none;
      width: 52px;
      height: 30px;
      border-radius: 15px;
      background: var(--line);
      transition: background 0.15s;
    }
    .switch span::after {
      content: '';
      position: absolute;
      top: 3px;
      left: 3px;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--text);
      transition: transform 0.15s;
    }
    .switch input:checked + span {
      background: var(--on);
    }
    .switch input:checked + span::after {
      transform: translateX(22px);
    }
    .switch input:focus-visible + span {
      outline: 2px solid var(--text);
      outline-offset: 2px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberList {
  readonly rows = input.required<readonly MemberRow[]>();
  readonly color = input.required<string>();
  readonly canReorder = input(false);
  readonly canSwitch = input(false);

  readonly moved = output<MemberMove>();
  readonly toggle = output<string>();
  readonly edit = output<string>();

  protected dropped(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex !== event.currentIndex) {
      this.moved.emit({ from: event.previousIndex, to: event.currentIndex });
    }
  }

  /** The arrow keys on a handle move its member up or down. */
  protected key(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const to = index + step;
    if (step === 0 || to < 0 || to >= this.rows().length) return;
    event.preventDefault();
    this.moved.emit({ from: index, to });
    // The focus stays on the moved member's handle (the rows are rendered again in the new order)
    const list = (event.currentTarget as HTMLElement).closest('.list')!;
    setTimeout(() => list.querySelectorAll<HTMLElement>('.handle')[to].focus());
  }
}
