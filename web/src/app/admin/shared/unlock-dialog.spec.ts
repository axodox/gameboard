import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n';
import { AdminBed, later, offline, refusal } from '../../../testing/admin';
import { settle, textOf } from '../../../testing/team';
import { UnlockDialog } from './unlock-dialog';

describe('UnlockDialog', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<UnlockDialog>>;
  let element: HTMLElement;
  let done: number;
  let closed: number;

  beforeEach(() => {
    bed = new AdminBed();
  });

  afterEach(() => element.remove());

  const create = async (first = false) => {
    fixture = TestBed.createComponent(UnlockDialog);
    fixture.componentRef.setInput('first', first);
    done = 0;
    closed = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    fixture.componentInstance.closed.subscribe(() => closed++);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const inputs = () => [...element.querySelectorAll<HTMLInputElement>('input')];
  const type = async (index: number, text: string) => {
    const input = inputs()[index];
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
  };
  const submit = async () => {
    element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle(fixture);
  };
  const error = () => textOf(element, '.error');
  const title = () => textOf(element, 'h2');
  const buttons = () => [...element.querySelectorAll<HTMLButtonElement>('[actions]')];

  it('unlocks with the PIN', async () => {
    await create();
    expect(title()).toBe('Unlock editing');
    expect(inputs().length).toBe(1);
    expect(inputs()[0].getAttribute('autocomplete')).toBe('current-password');
    expect(textOf(element, '.forgot')).toContain('Forgot it?');
    expect(buttons().map((b) => b.textContent!.trim())).toEqual(['Cancel', 'Unlock']);
    bed.api.on('POST /api/admin/sign-in', { token: 't' });
    await type(0, '24a68-10');
    expect(inputs()[0].value).toBe('246810');
    await submit();
    expect(bed.api.sent('POST /api/admin/sign-in')[0].body).toEqual({ pin: '246810' });
    expect(done).toBe(1);
  });

  it('asks for six digits at least, and typing clears the note', async () => {
    await create();
    await type(0, '123');
    await submit();
    expect(error()).toBe('At least 6 digits');
    expect(inputs()[0].classList.contains('invalid')).toBe(true);
    await type(0, '1234');
    expect(error()).toBe('');
    expect(bed.api.calls).toEqual([]);
  });

  it('says why unlocking failed, and empties the field', async () => {
    await create();
    bed.api.on('POST /api/admin/sign-in', refusal('pin.wrong', 400, { attemptsLeft: 3 }));
    await type(0, '111111');
    await submit();
    expect(error()).toContain('3');
    expect(inputs()[0].value).toBe('');
    expect(done).toBe(0);
  });

  it('is busy while unlocking', async () => {
    await create();
    const answer = later<unknown>();
    bed.api.on('POST /api/admin/sign-in', () => answer.promise);
    await type(0, '246810');
    // A double click: the second submit comes before the button is disabled, and is ignored
    element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await submit();
    expect(bed.api.sent('POST /api/admin/sign-in').length).toBe(1);
    expect(buttons().every((b) => b.disabled)).toBe(true);
    answer.resolve({ token: 't' });
    await settle(fixture);
    expect(buttons().some((b) => b.disabled)).toBe(false);
    expect(done).toBe(1);
  });

  it('sets the first PIN, entered twice', async () => {
    await create(true);
    expect(title()).toBe('Set the admin PIN');
    expect(inputs().length).toBe(2);
    expect(element.querySelector('.forgot')).toBeNull();
    expect(buttons().map((b) => b.textContent!.trim())).toEqual(['Later', 'Set PIN and unlock']);
    await type(0, '246810');
    await type(1, '246811');
    await submit();
    expect(error()).toBe('The PINs do not match');
    expect(inputs()[1].value).toBe('');
    expect(inputs()[0].classList.contains('invalid')).toBe(false);
    bed.api.on('POST /api/admin/pin', { token: 't' });
    await type(1, '246810');
    await submit();
    expect(bed.api.sent('POST /api/admin/pin')[0].body).toEqual({ pin: '246810' });
    expect(done).toBe(1);
  });

  it('turns into unlocking when a PIN was set elsewhere meanwhile', async () => {
    await create(true);
    bed.api.on('POST /api/admin/pin', refusal('pin.alreadySet', 409));
    bed.api.on('POST /api/admin/sign-in', refusal('pin.wrong'));
    await type(0, '135790');
    await type(1, '135790');
    await submit();
    expect(title()).toBe('Unlock editing');
    expect(error()).toBe('An admin PIN was set in another browser just now. Unlock with that PIN.');
  });

  it('turns into setting the PIN when it was reset meanwhile', async () => {
    await create();
    bed.api.on('POST /api/admin/sign-in', refusal('pin.notSet', 409));
    await type(0, '246810');
    await submit();
    expect(title()).toBe('Set the admin PIN');
    expect(error()).toContain('No admin PIN');
  });

  it('says when the server cannot be reached', async () => {
    await create();
    bed.api.on('POST /api/admin/sign-in', offline());
    await type(0, '246810');
    await submit();
    expect(error()).toBe(TestBed.inject(I18n).error(offline()));
  });

  it('says what went wrong otherwise', async () => {
    await create();
    bed.api.on('POST /api/admin/sign-in', new Error('broken'));
    await type(0, '246810');
    await submit();
    expect(error()).toBe('Something went wrong (Error: broken). Try again.');
  });

  it('closes with Cancel and Escape', async () => {
    await create();
    buttons()[0].click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBe(2);
  });
});
