import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { settle, textOf, textsOf } from '../../../testing/team';
import { EditorHeader } from './editor-header';

@Component({
  imports: [EditorHeader],
  template: `
    <app-editor-header
      back="Games"
      title="Platformer race"
      [sub]="sub()"
      [subGreen]="green()"
      [editable]="editable()"
      [dirty]="dirty()"
      [justSaved]="justSaved()"
      [savedText]="savedText()"
      [busy]="busy()"
      saveLabel="Save game"
      [primarySave]="primary()"
      (save)="saves = saves + 1"
      (discard)="discards = discards + 1"
    >
      <button type="button" class="extra">Start event</button>
    </app-editor-header>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly sub = signal<string | null>('Used in 2 event templates');
  readonly green = signal(false);
  readonly editable = signal(true);
  readonly dirty = signal(false);
  readonly justSaved = signal(false);
  readonly savedText = signal<string | null>(null);
  readonly busy = signal(false);
  readonly primary = signal(true);
  saves = 0;
  discards = 0;
}

describe('EditorHeader', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;
  let host: Host;
  let element: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const save = () =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === 'Save game',
    )!;
  const update = async (change: () => void) => {
    change();
    await settle(fixture);
  };

  it('shows the way back, the title and what can be done', async () => {
    expect(element.querySelector('a.back')!.getAttribute('href')).toBe('/admin');
    expect(textOf(element, 'a.back')).toBe('Games');
    expect(textOf(element, 'h1')).toBe('Platformer race');
    expect(textOf(element, '.sub')).toBe('Used in 2 event templates');
    expect(element.querySelector('.sub.green')).toBeNull();
    expect(save().disabled).toBe(true);
    expect(save().classList.contains('btn-primary')).toBe(true);
    expect(textOf(element, '.extra')).toBe('Start event');
    expect(element.querySelector('.dirty, .saved')).toBeNull();
  });

  it('offers Save and Discard while there are changes', async () => {
    await update(() => host.dirty.set(true));
    expect(textOf(element, '.dirty')).toBe('Unsaved changes');
    save().click();
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent!.trim() === 'Discard')!
      .click();
    expect([host.saves, host.discards]).toEqual([1, 1]);
    await update(() => host.busy.set(true));
    expect(save().disabled).toBe(true);
  });

  it('says what was saved', async () => {
    await update(() => host.justSaved.set(true));
    expect(textOf(element, '.saved')).toBe('Saved');
    await update(() => host.savedText.set('Saved · the big screen is updated'));
    expect(textOf(element, '.saved')).toBe('Saved · the big screen is updated');
  });

  it('hides the save controls when nothing can be edited', async () => {
    await update(() => {
      host.editable.set(false);
      host.sub.set(null);
      host.green.set(true);
    });
    expect(save()).toBeUndefined();
    expect(element.querySelector('.sub')).toBeNull();
    await update(() => {
      host.editable.set(true);
      host.primary.set(false);
      host.sub.set('Running');
    });
    expect(save().classList.contains('btn-primary')).toBe(false);
    expect(element.querySelector('.sub.green')).not.toBeNull();
    expect(textsOf(element, 'button').length).toBe(2);
  });
});
