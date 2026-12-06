import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { settle, textOf } from '../../../testing/team';
import { LeaveDialog, unsavedChangesGuard, UnsavedChanges } from './unsaved-changes';

@Component({
  imports: [LeaveDialog],
  template: `<app-leave-dialog [changes]="changes" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Editor {
  readonly dirty = signal(false);
  readonly changes = new UnsavedChanges(this.dirty);
}

describe('UnsavedChanges', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Editor>>;
  let editor: Editor;
  let element: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Editor);
    editor = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  });

  afterEach(() => element.remove());

  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const click = async (text: string) => {
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent!.trim() === text)!
      .click();
    await settle(fixture);
  };

  it('lets an editor without changes go', () => {
    expect(editor.changes.canLeave()).toBe(true);
    expect(unsavedChangesGuard({ canLeave: () => true }, null!, null!, null!)).toBe(true);
    expect(unload()).toBe(false);
    expect(element.querySelector('[role=dialog]')).toBeNull();
  });

  it('asks before an editor with changes is left', async () => {
    editor.dirty.set(true);
    expect(unload()).toBe(true);
    const leaving = editor.changes.canLeave() as Promise<boolean>;
    await settle(fixture);
    expect(textOf(element, 'h2')).toBe('Leave without saving?');
    await click('Keep editing');
    expect(await leaving).toBe(false);
    expect(element.querySelector('[role=dialog]')).toBeNull();

    const again = editor.changes.canLeave() as Promise<boolean>;
    await settle(fixture);
    await click('Discard and leave');
    expect(await again).toBe(true);
  });

  it('keeps editing when the question is closed', async () => {
    editor.dirty.set(true);
    const leaving = editor.changes.canLeave() as Promise<boolean>;
    await settle(fixture);
    element.querySelector<HTMLElement>('.backdrop')!.click();
    expect(await leaving).toBe(false);
  });

  it('stops listening when the editor goes', () => {
    editor.dirty.set(true);
    fixture.destroy();
    expect(unload()).toBe(false);
  });
});
