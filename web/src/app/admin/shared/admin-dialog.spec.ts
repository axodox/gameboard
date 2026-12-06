import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { settle } from '../../../testing/team';
import { AdminDialog } from './admin-dialog';

@Component({
  imports: [AdminDialog],
  template: `
    <button id="opener" type="button">Open</button>
    @if (open()) {
      <app-admin-dialog
        title="Archive?"
        [width]="520"
        [fill]="fill()"
        [busy]="busy()"
        (closed)="closed = closed + 1"
      >
        @if (field()) {
          <input id="field" />
        }
        <button actions id="cancel" type="button">Cancel</button>
        <button actions id="ok" type="button">OK</button>
      </app-admin-dialog>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly open = signal(false);
  readonly field = signal(true);
  readonly busy = signal(false);
  readonly fill = signal(false);
  closed = 0;
}

describe('AdminDialog', () => {
  let host: Host;
  let element: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
  });

  afterEach(() => element.remove());

  const open = async (field = true) => {
    host.field.set(field);
    element.querySelector<HTMLElement>('#opener')!.focus();
    host.open.set(true);
    await settle(fixture);
  };
  const key = (key: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey, cancelable: true, bubbles: true });
    document.activeElement!.dispatchEvent(event);
    return event;
  };
  const focused = () => document.activeElement?.id;

  it('is a modal dialog with its title, of the given width', async () => {
    await open();
    const dialog = element.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = element.querySelector('h2')!;
    expect(title.textContent).toBe('Archive?');
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.id);
    expect(dialog.style.width).toBe('520px');
    expect(dialog.classList.contains('fill')).toBe(false);
  });

  it('takes the window in fill mode', async () => {
    host.fill.set(true);
    await open();
    const dialog = element.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.style.width).toBe('');
    expect(dialog.classList.contains('fill')).toBe(true);
  });

  it('focuses the first field, or else the first button, and gives the focus back when closed', async () => {
    await open();
    expect(focused()).toBe('field');
    host.open.set(false);
    await settle(fixture);
    expect(focused()).toBe('opener');
    await open(false);
    expect(focused()).toBe('cancel');
  });

  it('keeps Tab inside', async () => {
    await open();
    element.querySelector<HTMLElement>('#ok')!.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(focused()).toBe('field');
    expect(key('Tab', true).defaultPrevented).toBe(true);
    expect(focused()).toBe('ok');
    // Between the edges Tab moves on as usual
    element.querySelector<HTMLElement>('#cancel')!.focus();
    expect(key('Tab').defaultPrevented).toBe(false);
    expect(key('Tab', true).defaultPrevented).toBe(false);
    // The focus outside (the page behind it) comes back in
    element.querySelector<HTMLElement>('#opener')!.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(focused()).toBe('field');
    expect(key('a').defaultPrevented).toBe(false);
  });

  it('closes with Escape and a click outside, except while busy', async () => {
    await open();
    key('Escape');
    element.querySelector<HTMLElement>('.backdrop')!.click();
    expect(host.closed).toBe(2);
    host.busy.set(true);
    await settle(fixture);
    key('Escape');
    element.querySelector<HTMLElement>('.backdrop')!.click();
    expect(host.closed).toBe(2);
  });
});
