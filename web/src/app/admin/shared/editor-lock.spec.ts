import { TestBed } from '@angular/core/testing';
import { AdminBed, refusal } from '../../../testing/admin';
import { settle, textOf } from '../../../testing/team';
import { EditorLock } from './editor-lock';

describe('EditorLock', () => {
  let bed: AdminBed;
  let element: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<EditorLock>>;

  beforeEach(() => {
    bed = new AdminBed();
  });

  afterEach(() => element.remove());

  const create = async () => {
    fixture = TestBed.createComponent(EditorLock);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const click = async (text: string) => {
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent!.trim() === text)!
      .click();
    await settle(fixture);
  };

  it('opens the unlock dialog at once, and again with Unlock editing', async () => {
    bed.api.on('GET /api/admin/pin', { isSet: true });
    await create();
    expect(textOf(element, '.locked h2')).toBe('Editing is locked');
    expect(textOf(element, '.locked p')).toContain('Unlock editing with the admin PIN');
    expect(element.querySelector('a')!.getAttribute('href')).toBe('/admin');
    expect(textOf(element, '[role=dialog] h2')).toBe('Unlock editing');
    await click('Cancel');
    expect(element.querySelector('[role=dialog]')).toBeNull();
    await click('Unlock editing');
    bed.api.on('POST /api/admin/sign-in', { token: 't' });
    const input = element.querySelector<HTMLInputElement>('[role=dialog] input')!;
    input.value = '246810';
    input.dispatchEvent(new Event('input'));
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(element.querySelector('[role=dialog]')).toBeNull();
    expect(bed.session.unlocked()).toBe(true);
  });

  it('sets the first PIN, and says when the session ended', async () => {
    bed.unlock();
    bed.api.on('GET /api/admin/session', refusal('session.ended', 401));
    await bed.session.verify();
    bed.api.on('GET /api/admin/pin', { isSet: false });
    await create();
    expect(textOf(element, '.locked p')).toContain('admin PIN was reset');
    expect(textOf(element, '[role=dialog] h2')).toBe('Set the admin PIN');
  });
});
