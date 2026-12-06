import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmSheet } from '../shared/confirm-sheet/confirm-sheet';
import { KitPage, sampleActionMs } from './kit-page';

describe('KitPage', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<KitPage>>;
  let sheet: ReturnType<typeof TestBed.createComponent<ConfirmSheet>>;
  let element: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(KitPage);
    sheet = TestBed.createComponent(ConfirmSheet);
    element = fixture.nativeElement as HTMLElement;
    await settle();
  });

  /** Waits `ms` (the sample action takes real time) and lets the pages update. */
  async function settle(ms = 0): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await fixture.whenStable();
    await sheet.whenStable();
  }
  const sheetElement = () => sheet.nativeElement as HTMLElement;
  const button = (text: string) =>
    Array.from(element.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
  const slideKnob = (root: HTMLElement, index = 0) =>
    root.querySelectorAll<HTMLElement>('[role=slider]')[index];
  const end = (knob: HTMLElement) =>
    knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));

  it('has both sliders, and resets them', async () => {
    expect(button('Reset the sliders').disabled).toBe(true);
    end(slideKnob(element, 0));
    end(slideKnob(element, 1));
    await settle();
    expect(slideKnob(element, 1).getAttribute('aria-valuenow')).toBe('100');
    expect(button('Reset the sliders').disabled).toBe(false);
    button('Reset the sliders').click();
    await settle();
    expect(slideKnob(element, 0).getAttribute('aria-valuenow')).toBe('0');
    expect(slideKnob(element, 1).getAttribute('aria-valuenow')).toBe('0');
  });

  it('confirms with the sample sheet', async () => {
    button('Open a confirmation sheet').click();
    await settle();
    expect(sheetElement().querySelector('h2')?.textContent).toBe('Add 5 minutes?');
    end(slideKnob(sheetElement()));
    await settle(sampleActionMs + 50);
    expect(sheetElement().querySelector('[role=dialog]')).toBeNull();
    expect(element.querySelector('.result')?.textContent?.trim()).toBe('Last result: confirmed');
  });

  it('fails the next confirmation when asked, then the sheet can be cancelled', async () => {
    const failNext = element.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    failNext.checked = true;
    failNext.dispatchEvent(new Event('change'));
    button('Open a confirmation sheet').click();
    await settle();
    end(slideKnob(sheetElement()));
    await settle(sampleActionMs + 50);
    expect(sheetElement().querySelector('[role=alert]')?.textContent).toContain('No connection');
    expect(element.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);

    sheetElement().querySelector<HTMLButtonElement>('button.cancel')!.click();
    await settle();
    expect(element.querySelector('.result')?.textContent?.trim()).toBe('Last result: cancelled');
  });

  it('shows numbers in the language', () => {
    expect(element.querySelector('.numbers')?.textContent?.trim()).toBe(
      '3,040 · 1,240 · +100 · −35 · 12:47',
    );
  });

  it('checks a PIN from the keypad or the button', async () => {
    const digit = (d: string) =>
      element.querySelector<HTMLButtonElement>(`button[aria-label="Digit ${d}"]`)!;
    for (const d of '12345') digit(d).click();
    await settle();
    expect(button('Check PIN').disabled).toBe(true);
    digit('6').click();
    await settle();
    button('Check PIN').click();
    await settle();
    expect(element.querySelectorAll('.result')[0].textContent?.trim()).toBe('Entered 6 digits');
    expect(element.querySelectorAll('app-pin-dots .on').length).toBe(0);

    for (const d of '1234567') digit(d).click();
    await settle();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(element.querySelectorAll('.result')[0].textContent?.trim()).toBe('Entered 7 digits');
  });
});
