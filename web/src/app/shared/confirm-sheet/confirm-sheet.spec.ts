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

  it('says that the action is being sent instead of confirmed', async () => {
    const step = deferred<void>();
    void open(() => step.promise);
    await fixture.whenStable();
    slide();
    await fixture.whenStable();
    expect(element.querySelector('.text')?.textContent?.trim()).toBe('Sending…');
    step.resolve();
  });

  describe('focus', () => {
    let opener: HTMLButtonElement;
    const knob = () => element.querySelector<HTMLElement>('[role=slider]')!;
    const tab = (shiftKey = false, key = 'Tab') => {
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented;
    };

    beforeEach(() => {
      opener = document.createElement('button');
      document.body.append(opener);
      opener.focus();
    });

    afterEach(() => opener.remove());

    it('moves into the sheet when it opens, and back to the opener when it closes', async () => {
      await open();
      expect(document.activeElement).toBe(cancelButton());
      confirmation.cancel();
      await fixture.whenStable();
      expect(document.activeElement).toBe(opener);
    });

    it('stays inside the open sheet with Tab and Shift+Tab', async () => {
      expect(tab()).toBe(false);
      await open();
      // Cancel, then the knob, then round again
      expect(tab()).toBe(false);
      knob().focus();
      expect(tab()).toBe(true);
      expect(document.activeElement).toBe(cancelButton());
      expect(tab(true)).toBe(true);
      expect(document.activeElement).toBe(knob());
      expect(tab(true)).toBe(false);
      expect(tab(false, 'a')).toBe(false);

      // From the page behind, Tab comes back to the sheet
      opener.focus();
      expect(tab()).toBe(true);
      expect(document.activeElement).toBe(cancelButton());
    });

    it('keeps the focus where it is while the action runs', async () => {
      const step = deferred<void>();
      void open(() => step.promise);
      await fixture.whenStable();
      knob().focus();
      slide();
      await fixture.whenStable();
      expect(tab()).toBe(true);
      expect(document.activeElement).toBe(knob());
      step.resolve();
    });
  });
});
