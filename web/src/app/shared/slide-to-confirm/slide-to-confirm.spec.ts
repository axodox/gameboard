import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SlideToConfirm } from './slide-to-confirm';

@Component({
  imports: [SlideToConfirm],
  template: `<app-slide-to-confirm
    label="Slide to approve"
    color="#FF8A3D"
    [direction]="direction()"
    [disabled]="disabled()"
    [busy]="busy()"
    [(done)]="done"
  />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly direction = signal<'right' | 'left'>('right');
  readonly disabled = signal(false);
  readonly busy = signal(false);
  readonly done = signal(false);
}

/** The track is 300 px wide, the knob 48 px with 3 px gaps: it can go 246 px. */
const travel = 246;

describe('SlideToConfirm', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;
  let host: Host;
  let knob: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    // jsdom has no layout and no pointer capture (writable: the test files may share the window)
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(48);
    // A right slider's knob is 3 px from the left end, a left slider's 3 px from the right end
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(() =>
      host.direction() === 'left' ? 300 - 48 - 3 : 3,
    );
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await fixture.whenStable();
    knob = (fixture.nativeElement as HTMLElement).querySelector('[role=slider]')!;
  });

  afterEach(() => vi.restoreAllMocks());

  const pointer = (type: string, clientX: number, init: PointerEventInit = {}) =>
    knob.dispatchEvent(
      new PointerEvent(type, { clientX, button: 0, pointerId: 1, bubbles: true, ...init }),
    );
  const key = (k: string) => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    knob.dispatchEvent(event);
    return event;
  };
  const value = () => knob.getAttribute('aria-valuenow');
  const text = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.text')?.textContent?.trim();

  it('confirms when the knob is dragged to the end', async () => {
    pointer('pointerdown', 20);
    expect(knob.setPointerCapture).toHaveBeenCalledWith(1);
    pointer('pointermove', 20 + travel / 2);
    await fixture.whenStable();
    expect(value()).toBe('50');
    expect(knob.classList.contains('dragging')).toBe(true);

    pointer('pointerup', 20 + travel * 0.95);
    await fixture.whenStable();
    expect(host.done()).toBe(true);
    expect(value()).toBe('100');
    expect(text()).toBe('Confirmed');
    expect(knob.getAttribute('aria-disabled')).toBe('true');
    expect(knob.getAttribute('tabindex')).toBe('-1');
    pointer('lostpointercapture', 0);
  });

  it('sends the knob back when it is let go too early', async () => {
    pointer('pointerdown', 20);
    pointer('pointermove', 20 + travel * 0.8);
    pointer('pointerup', 20 + travel * 0.8);
    await fixture.whenStable();
    expect(host.done()).toBe(false);
    expect(value()).toBe('0');
    expect(text()).toBe('Slide to approve');
    expect(knob.getAttribute('tabindex')).toBe('0');
  });

  it('keeps the knob on the track', async () => {
    pointer('pointerdown', 100);
    pointer('pointermove', 0);
    await fixture.whenStable();
    expect(value()).toBe('0');
    pointer('pointermove', 1000);
    await fixture.whenStable();
    expect(value()).toBe('100');
  });

  it('sends the knob back when the browser takes the pointer', async () => {
    pointer('pointerdown', 20);
    pointer('pointermove', 20 + travel);
    pointer('pointercancel', 20 + travel);
    pointer('pointerup', 20 + travel);
    await fixture.whenStable();
    expect(host.done()).toBe(false);
    expect(value()).toBe('0');
  });

  it('ignores moves without a grab and other mouse buttons', async () => {
    pointer('pointermove', 200);
    pointer('pointerup', 300);
    pointer('lostpointercapture', 0);
    pointer('pointerdown', 20, { button: 2 });
    pointer('pointermove', 20 + travel);
    pointer('pointerup', 20 + travel);
    await fixture.whenStable();
    expect(host.done()).toBe(false);
  });

  it('slides to the left when the direction is left', async () => {
    host.direction.set('left');
    await fixture.whenStable();
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector('app-slide-to-confirm')
        ?.classList.contains('left'),
    ).toBe(true);
    pointer('pointerdown', 280);
    pointer('pointerup', 280 + travel);
    expect(host.done()).toBe(false);
    // The knob starts at the right end, and has the same way to go
    pointer('pointerdown', 280);
    pointer('pointermove', 270);
    await fixture.whenStable();
    expect(value()).toBe('4');
    pointer('pointerup', 280 - travel / 2);
    expect(host.done()).toBe(false);
    pointer('pointerdown', 280);
    pointer('pointerup', 280 - travel);
    expect(host.done()).toBe(true);
  });

  it('goes back when it is disabled while dragged', async () => {
    pointer('pointerdown', 20);
    pointer('pointermove', 20 + travel / 2);
    host.disabled.set(true);
    await fixture.whenStable();
    pointer('pointermove', 20 + travel);
    await fixture.whenStable();
    expect(value()).toBe('0');
    expect(knob.classList.contains('dragging')).toBe(false);

    host.disabled.set(false);
    await fixture.whenStable();
    pointer('pointerdown', 20);
    host.disabled.set(true);
    await fixture.whenStable();
    pointer('pointerup', 20 + travel);
    expect(host.done()).toBe(false);
    expect(value()).toBe('0');
  });

  it('says that the confirmed action is being sent', async () => {
    host.busy.set(true);
    key('End');
    await fixture.whenStable();
    expect(text()).toBe('Sending…');
    expect(knob.querySelector('.spinner')).not.toBeNull();

    host.busy.set(false);
    await fixture.whenStable();
    expect(text()).toBe('Confirmed');
    expect(knob.querySelector('.spinner')).toBeNull();
  });

  it('does nothing while disabled', async () => {
    host.disabled.set(true);
    await fixture.whenStable();
    pointer('pointerdown', 20);
    pointer('pointerup', 20 + travel);
    key('End');
    expect(host.done()).toBe(false);
    expect(knob.getAttribute('aria-disabled')).toBe('true');
  });

  it('cannot be slid again until done is reset, then the knob returns', async () => {
    key('End');
    expect(host.done()).toBe(true);
    await fixture.whenStable();
    pointer('pointerdown', 20);
    pointer('pointerup', 20 + travel);
    expect(key('End').defaultPrevented).toBe(false);

    host.done.set(false);
    await fixture.whenStable();
    expect(value()).toBe('0');
  });

  it('returns the knob on reset, even when done went back and forth before the binding noticed', async () => {
    const slider = fixture.debugElement.children[0].componentInstance as SlideToConfirm;
    key('End');
    host.done.set(false);
    await fixture.whenStable();
    expect(value()).toBe('100');

    slider.reset();
    await fixture.whenStable();
    expect(value()).toBe('0');
    expect(host.done()).toBe(false);
  });

  it('works with the arrow keys in the direction of the slide', async () => {
    expect(key('ArrowRight').defaultPrevented).toBe(true);
    key('ArrowUp');
    await fixture.whenStable();
    expect(value()).toBe('50');
    key('ArrowLeft');
    key('ArrowDown');
    key('ArrowDown');
    await fixture.whenStable();
    expect(value()).toBe('0');
    key('ArrowRight');
    key('Home');
    await fixture.whenStable();
    expect(value()).toBe('0');
    expect(key('Enter').defaultPrevented).toBe(false);
    for (let i = 0; i < 3; i++) key('ArrowRight');
    expect(host.done()).toBe(false);
    key('ArrowRight');
    expect(host.done()).toBe(true);
    await fixture.whenStable();

    host.done.set(false);
    host.direction.set('left');
    await fixture.whenStable();
    key('ArrowLeft');
    await fixture.whenStable();
    expect(value()).toBe('25');
    key('ArrowRight');
    await fixture.whenStable();
    expect(value()).toBe('0');
  });
});
