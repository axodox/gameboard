import { CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { textsOf } from '../../../testing/team';
import { MemberList, MemberMove, MemberRow } from './member-list';
import { DraftMember } from './team-draft';

function row(id: string, name: string, overrides: Partial<DraftMember> = {}, editable = true): MemberRow {
  return {
    member: { id, name, isActive: true, photoConsent: true, photo: null, photoChanged: false, isNew: false, ...overrides },
    note: `${name} note`,
    editable,
  };
}

describe('MemberList', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<MemberList>>;
  let element: HTMLElement;
  let moves: MemberMove[];
  let toggled: string[];
  let edited: string[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(MemberList);
    fixture.componentRef.setInput('rows', [
      row('a', 'Anna', { photo: 'data:anna' }),
      row('b', 'Bence', { isActive: false, photo: 'data:bence', photoConsent: false }, false),
      row('c', 'Cili'),
    ]);
    fixture.componentRef.setInput('color', '#FF8A3D');
    moves = [];
    toggled = [];
    edited = [];
    fixture.componentInstance.moved.subscribe((move) => moves.push(move));
    fixture.componentInstance.toggle.subscribe((id) => toggled.push(id));
    fixture.componentInstance.edit.subscribe((id) => edited.push(id));
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const handles = () => [...element.querySelectorAll<HTMLButtonElement>('.handle')];

  it('shows the members, locked by default', () => {
    expect(textsOf(element, '.name')).toEqual(['Anna', 'Bence', 'Cili']);
    expect(textsOf(element, '.note')).toEqual(['Anna note', 'Bence note', 'Cili note']);
    expect(handles()).toEqual([]);
    expect(element.querySelectorAll('.row.locked').length).toBe(3);
    expect(element.querySelectorAll('[role=switch]').length).toBe(0);
    // A photo is only shown with consent
    expect(element.querySelectorAll('img').length).toBe(1);
    expect(element.querySelectorAll('.texts.off').length).toBe(1);
  });

  it('opens the editor of an editable member', () => {
    const edits = [...element.querySelectorAll<HTMLButtonElement>('.edit')];
    expect(edits.map((b) => b.getAttribute('aria-label'))).toEqual(['Edit Anna', 'Edit Cili']);
    edits[1].click();
    expect(edited).toEqual(['c']);
  });

  it('switches members on and off', async () => {
    fixture.componentRef.setInput('canSwitch', true);
    await fixture.whenStable();
    const switches = [...element.querySelectorAll<HTMLInputElement>('[role=switch]')];
    expect(switches.map((s) => s.checked)).toEqual([true, false, true]);
    expect(switches[1].getAttribute('aria-label')).toBe('Bence active');
    switches[1].click();
    expect(toggled).toEqual(['b']);
  });

  it('reorders by dragging', async () => {
    fixture.componentRef.setInput('canReorder', true);
    await fixture.whenStable();
    expect(handles().length).toBe(3);
    const list = fixture.debugElement.query(By.directive(CdkDropList)).injector.get(CdkDropList);
    list.dropped.emit({ previousIndex: 0, currentIndex: 0 } as CdkDragDrop<unknown>);
    list.dropped.emit({ previousIndex: 0, currentIndex: 2 } as CdkDragDrop<unknown>);
    expect(moves).toEqual([{ from: 0, to: 2 }]);
  });

  it('reorders with the arrow keys on a handle, keeping the focus on it', async () => {
    fixture.componentRef.setInput('canReorder', true);
    await fixture.whenStable();
    vi.useFakeTimers();
    const press = (index: number, key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      handles()[index].dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(handles()[0].getAttribute('aria-label')).toBe('Move Anna (arrow keys)');
    expect(press(0, 'ArrowUp')).toBe(false);
    expect(press(2, 'ArrowDown')).toBe(false);
    expect(press(1, 'Enter')).toBe(false);
    expect(moves).toEqual([]);
    expect(press(1, 'ArrowDown')).toBe(true);
    vi.runAllTimers();
    expect(document.activeElement).toBe(handles()[2]);
    expect(press(1, 'ArrowUp')).toBe(true);
    expect(moves).toEqual([
      { from: 1, to: 2 },
      { from: 1, to: 0 },
    ]);
    vi.runAllTimers();
    expect(document.activeElement).toBe(handles()[0]);
    vi.useRealTimers();
  });
});
