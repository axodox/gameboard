import { TestBed } from '@angular/core/testing';
import { settle, textsOf } from '../../../testing/team';
import { EventDetails } from './event-details';

describe('EventDetails', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<EventDetails>>;
  let element: HTMLElement;
  let events: unknown[][];

  const create = async (inputs: Record<string, unknown> = {}) => {
    fixture = TestBed.createComponent(EventDetails);
    fixture.componentRef.setInput('name', 'Friday');
    fixture.componentRef.setInput('description', 'Snacks');
    fixture.componentRef.setInput('time', '17:30');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    events = [];
    const component = fixture.componentInstance;
    component.nameChange.subscribe((value) => events.push(['name', value]));
    component.descriptionChange.subscribe((value) => events.push(['description', value]));
    component.timeChange.subscribe((value) => events.push(['time', value]));
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const name = () => element.querySelector<HTMLInputElement>('input[type=text]')!;
  const description = () => element.querySelector<HTMLTextAreaElement>('textarea')!;
  const time = () => element.querySelector<HTMLInputElement>('input[type=time]')!;
  const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string, kind = 'input') => {
    field.value = text;
    field.dispatchEvent(new Event(kind));
  };

  it('shows the event and says what changed', async () => {
    await create();
    expect(name().value).toBe('Friday');
    expect(name().maxLength).toBe(40);
    expect(description().value).toBe('Snacks');
    expect(time().value).toBe('17:30');
    expect(textsOf(element, '.field-label')).toEqual([
      'Name',
      'Description',
      'Planned start',
      'Teams',
    ]);
    type(name(), 'Friday cup');
    type(description(), 'Pizza');
    type(time(), '18:00', 'change');
    expect(events).toEqual([
      ['name', 'Friday cup'],
      ['description', 'Pizza'],
      ['time', '18:00'],
    ]);
  });

  it('puts the time back when the field is cleared', async () => {
    await create();
    type(time(), '', 'change');
    expect(time().value).toBe('17:30');
    expect(events).toEqual([]);
  });

  it('locks the start time of a started event, and everything when read only', async () => {
    await create({ timeLabel: 'agendaEditor.startedAt', timeLocked: true, time: '18:02' });
    expect(textsOf(element, '.field-label')[2]).toBe('Started at');
    // As text in 24 hour time, not in a time field the browser writes its own way ("06:02 PM")
    expect(time()).toBeNull();
    expect(textsOf(element, '.started')).toEqual(['18:02']);
    expect([name().disabled, description().disabled]).toEqual([false, false]);
    await create({ readonly: true });
    expect([name().disabled, description().disabled, time().disabled]).toEqual([true, true, true]);
  });
});
