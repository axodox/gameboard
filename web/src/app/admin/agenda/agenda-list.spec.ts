import { CdkDropList } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { settle, textsOf } from '../../../testing/team';
import { AgendaList, AgendaRow, lengthLimits } from './agenda-list';

describe('AgendaList', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<AgendaList>>;
  let element: HTMLElement;
  let events: unknown[][];

  const row = (overrides: Partial<AgendaRow>): AgendaRow => ({
    id: 'm1',
    kind: 'match',
    time: '17:30',
    title: 'Match 1 · Kart cup',
    sub: 'Free play · 20 min',
    seconds: 1200,
    fixed: false,
    now: false,
    ...overrides,
  });
  const rows = [
    row({ id: 'm1', fixed: true, sub: 'Team Orange won · 120 : 80' }),
    row({
      id: 'b1',
      kind: 'break',
      title: 'Break · 10 min',
      sub: '',
      seconds: 600,
      fixed: true,
      now: true,
    }),
    row({ id: 'm2', title: 'Match 2 · Kart cup', time: '18:00' }),
    row({ id: 'b2', kind: 'break', title: 'Break · 5 min', sub: '', seconds: 600, time: '18:20' }),
  ];

  const create = async (shown: AgendaRow[], readonly = false) => {
    fixture = TestBed.createComponent(AgendaList);
    fixture.componentRef.setInput('rows', shown);
    fixture.componentRef.setInput('readonly', readonly);
    events = [];
    const component = fixture.componentInstance;
    component.moved.subscribe((value) => events.push(['moved', value]));
    component.removed.subscribe((value) => events.push(['removed', value]));
    component.resized.subscribe((value) => events.push(['resized', value]));
    component.editRules.subscribe((value) => events.push(['editRules', value]));
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const byLabel = (label: string) => element.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
  const handles = () => [...element.querySelectorAll<HTMLButtonElement>('.handle')];
  const press = (target: HTMLElement, key: string) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  afterEach(() => element?.remove());

  it('knows the lengths of matches and breaks', () => {
    expect(lengthLimits('match')).toEqual({ min: 5, max: 180, step: 5 });
    expect(lengthLimits('break')).toEqual({ min: 5, max: 240, step: 5 });
  });

  it('shows the fixed items as they are, and the upcoming ones with their controls', async () => {
    await create(rows);
    expect(textsOf(element, '.row .title')).toEqual([
      'Match 1 · Kart cup',
      'Break · 10 min',
      'Match 2 · Kart cup',
      'Break · 5 min',
    ]);
    expect(textsOf(element, '.row .sub')).toEqual([
      'Team Orange won · 120 : 80',
      'Free play · 20 min',
    ]);
    expect(textsOf(element, '.row.fixed .time')).toEqual(['17:30', '17:30']);
    expect(textsOf(element, '.chip.now')).toEqual(['Now']);
    expect(element.querySelectorAll('.row.fixed .controls, .row.fixed .remove').length).toBe(0);
    expect(handles().map((h) => h.getAttribute('aria-label'))).toEqual([
      'Move Match 2 · Kart cup (arrow keys)',
      'Move Break · 5 min (arrow keys)',
    ]);
    expect(
      element.querySelector<HTMLInputElement>('[aria-label="Length of Match 2 · Kart cup"]')!.value,
    ).toBe('20');
    expect(byLabel('Shorter break')).not.toBeNull();
    expect(byLabel('Longer match')).not.toBeNull();
  });

  it('says what changed', async () => {
    await create(rows);
    (element.querySelector('.controls .btn') as HTMLButtonElement).click();
    byLabel('Longer match').click();
    byLabel('Shorter break').click();
    byLabel('Remove Break · 5 min').click();
    expect(events).toEqual([
      ['editRules', 'm2'],
      ['resized', { id: 'm2', seconds: 1500 }],
      ['resized', { id: 'b2', seconds: 300 }],
      ['removed', 'b2'],
    ]);
  });

  it('moves items dropped somewhere else', async () => {
    await create(rows);
    const list = fixture.debugElement.query(By.directive(CdkDropList));
    list.triggerEventHandler('cdkDropListDropped', { previousIndex: 1, currentIndex: 1 });
    list.triggerEventHandler('cdkDropListDropped', { previousIndex: 1, currentIndex: 0 });
    expect(events).toEqual([['moved', { from: 1, to: 0 }]]);
  });

  it('moves items with the arrow keys, keeping the focus on the moved item', async () => {
    await create(rows);
    const [first, second] = handles();
    expect(press(first, 'ArrowUp')).toBe(false);
    expect(press(second, 'ArrowDown')).toBe(false);
    expect(press(first, 'Enter')).toBe(false);
    expect(events).toEqual([]);
    expect(press(first, 'ArrowDown')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(second);
    expect(press(second, 'ArrowUp')).toBe(true);
    expect(events).toEqual([
      ['moved', { from: 0, to: 1 }],
      ['moved', { from: 1, to: 0 }],
    ]);
  });

  it('only shows the agenda when it is read only', async () => {
    await create(rows, true);
    expect(handles()).toEqual([]);
    expect(element.querySelectorAll('.grip').length).toBe(4);
    expect(element.querySelectorAll('.controls, .remove').length).toBe(0);
  });
});
