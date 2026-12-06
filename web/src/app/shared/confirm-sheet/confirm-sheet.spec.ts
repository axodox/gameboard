import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import { deferred } from '../../../testing/fake-hub';
import { ConfirmSheet } from './confirm-sheet';
import { Confirmation } from './confirmation';

describe('ConfirmSheet', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<ConfirmSheet>>;
  let confirmation: Confirmation;
  let element: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    fixture = TestBed.createComponent(ConfirmSheet);
    confirmation = TestBed.inject(Confirmation);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const open = async (action: () => Promise<unknown> = () => Promise.resolve(), color?: string) => {
    const result = confirmation.open({
      title: 'Add 5 minutes?',
      detail: 'The match ends at 18:40.',
      slideLabel: 'Slide to add',
      action,
      color,
    });
    await fixture.whenStable();
    // Wrapped: an async function would wait for a returned promise
    return { result };
  };
  const slide = () => {
    const knob = element.querySelector('[role=slider]')!;
    knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  };
  const cancelButton = () => element.querySelector<HTMLButtonElement>('button.cancel')!;

  it('is closed until an action asks for a confirmation', () => {
    expect(element.querySelector('[role=dialog]')).toBeNull();
  });

  it('describes the action and confirms it with the slider', async () => {
    const step = deferred<void>();
    const { result } = await open(() => step.promise, '#FFD27A');
    const dialog = element.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.querySelector('h2')?.textContent).toBe('Add 5 minutes?');
    expect(dialog.querySelector('#confirm-detail')?.textContent).toBe('The match ends at 18:40.');
    expect(dialog.querySelector('[role=slider]')?.getAttribute('aria-label')).toBe('Slide to add');
    expect(dialog.style.borderTopColor).toBe('rgb(255, 210, 122)');
    expect(cancelButton().textContent?.trim()).toBe('Cancel');

    slide();
    await fixture.whenStable();
    expect(confirmation.busy()).toBe(true);
    expect(cancelButton().disabled).toBe(true);
    (element.querySelector('.backdrop') as HTMLElement).click();
    expect(confirmation.request()).not.toBeNull();

    step.resolve();
    await expect(result).resolves.toBe(true);
    await fixture.whenStable();
    expect(element.querySelector('[role=dialog]')).toBeNull();
  });

  it('closes with Cancel, a tap outside or Escape', async () => {
    let { result } = await open();
    cancelButton().click();
    await expect(result).resolves.toBe(false);

    ({ result } = await open());
    (element.querySelector('.backdrop') as HTMLElement).click();
    await expect(result).resolves.toBe(false);

    ({ result } = await open());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await expect(result).resolves.toBe(false);
    await fixture.whenStable();
    expect(element.querySelector('[role=dialog]')).toBeNull();
  });

  it('shows the error of a failed action and brings the slider back', async () => {
    void open(() => Promise.reject(new ApiError(400, { status: 400, code: 'pin.invalid' })));
    await fixture.whenStable();
    slide();
    await fixture.whenStable();
    expect(element.querySelector('[role=alert]')?.textContent).toBe('The PIN is 6 to 12 digits.');
    expect(element.querySelector('[role=slider]')?.getAttribute('aria-valuenow')).toBe('0');
    expect(cancelButton().disabled).toBe(false);
  });
});
