import { TestBed } from '@angular/core/testing';
import { settle } from '../../../testing/team';
import { Stepper } from './stepper';

describe('Stepper', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Stepper>>;
  let element: HTMLElement;
  let changes: number[];

  const create = async (inputs: Record<string, unknown>) => {
    fixture = TestBed.createComponent(Stepper);
    fixture.componentRef.setInput('label', 'Points');
    fixture.componentRef.setInput('lessLabel', 'Fewer points');
    fixture.componentRef.setInput('moreLabel', 'More points');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    changes = [];
    fixture.componentInstance.valueChange.subscribe((value) => changes.push(value));
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const less = () => element.querySelector<HTMLButtonElement>('[aria-label="Fewer points"]')!;
  const more = () => element.querySelector<HTMLButtonElement>('[aria-label="More points"]')!;
  const field = () => element.querySelector<HTMLInputElement>('input')!;
  const type = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('change'));
  };

  it('steps between its limits', async () => {
    await create({ value: 10, min: 5, max: 12, step: 5 });
    expect(field().value).toBe('10');
    expect(field().getAttribute('aria-label')).toBe('Points');
    less().click();
    more().click();
    expect(changes).toEqual([5, 12]);
    fixture.componentRef.setInput('value', 5);
    await settle(fixture);
    expect(less().disabled).toBe(true);
    fixture.componentRef.setInput('value', 12);
    await settle(fixture);
    expect(more().disabled).toBe(true);
  });

  it('shows its sign and unit, and no limits by default', async () => {
    await create({ value: 3, prefix: '+', unit: 'min' });
    expect(element.querySelector('.sign')!.textContent).toBe('+');
    expect([...element.querySelectorAll('.affix')].map((a) => a.textContent)).toEqual(['min']);
    expect(element.querySelector('.value.signed:not(.negative)')).not.toBeNull();
    // A minus: the number in the penalty color
    await create({ value: 20, prefix: '−' });
    expect(element.querySelector('.value.signed.negative .sign')!.textContent).toBe('−');
    await create({ value: 0 });
    expect(element.querySelectorAll('.sign, .affix, .signed').length).toBe(0);
    expect(less().disabled).toBe(true);
    expect(more().disabled).toBe(false);
  });

  it('takes typed numbers, rounded and kept within the limits', async () => {
    await create({ value: 10, min: 5, max: 100 });
    type('42.4');
    type('1000');
    type('1');
    expect(changes).toEqual([42, 100, 5]);
    expect(field().value).toBe('5');
    // The same value, or something which is not a number, puts the number back
    type('10');
    type('');
    expect(changes.length).toBe(3);
    expect(field().value).toBe('10');
  });

  it('shows zero as its text for none', async () => {
    await create({ value: 0, none: 'None' });
    expect(field().value).toBe('');
    expect(field().placeholder).toBe('None');
    fixture.componentRef.setInput('value', 25);
    await settle(fixture);
    type('');
    expect(changes).toEqual([0]);
    expect(field().value).toBe('');
  });
});
