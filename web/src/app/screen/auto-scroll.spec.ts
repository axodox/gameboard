import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { settle } from '../../testing/team';
import { AutoScroll } from './auto-scroll';

@Component({
  imports: [AutoScroll],
  template: `
    @if (shown()) {
      <div class="rows" appAutoScroll><div class="track"></div></div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly shown = signal(true);
}

/** A ResizeObserver of the tests: `report` calls back the observers, as a browser does when a size changed. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly watched: Element[] = [];
  disconnected = false;

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeObserver.all.push(this);
  }

  observe(target: Element): void {
    this.watched.push(target);
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  static report(): void {
    for (const observer of FakeObserver.all)
      observer.callback([], observer as unknown as ResizeObserver);
  }
}

describe('AutoScroll', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;
  let viewport: HTMLElement;
  let track: HTMLElement;
  /** The sizes jsdom does not lay out (px). */
  let sizes: { viewport: number; track: number };
  let animations: {
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
    cancel: ReturnType<typeof vi.fn>;
  }[];

  const create = async () => {
    FakeObserver.all = [];
    vi.stubGlobal('ResizeObserver', FakeObserver);
    document.documentElement.style.fontSize = '16px';
    sizes = { viewport: 200, track: 200 };
    animations = [];
    fixture = TestBed.createComponent(Host);
    const element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    viewport = element.querySelector('.rows')!;
    track = element.querySelector('.track')!;
    Object.defineProperty(viewport, 'clientHeight', { get: () => sizes.viewport });
    Object.defineProperty(track, 'offsetHeight', { get: () => sizes.track });
    track.animate = (keyframes, options) => {
      const animation = {
        keyframes: keyframes as Keyframe[],
        options: options as KeyframeAnimationOptions,
        cancel: vi.fn(),
      };
      animations.push(animation);
      return animation as unknown as Animation;
    };
  };
  /** The track's sizes change, and the observer says so. */
  const resize = (viewportHeight: number, trackHeight: number) => {
    sizes = { viewport: viewportHeight, track: trackHeight };
    FakeObserver.report();
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty('font-size');
  });

  it('watches the visible part and the track once rendered', async () => {
    await create();
    expect(FakeObserver.all.length).toBe(1);
    expect(FakeObserver.all[0].watched).toEqual([viewport, track]);
  });

  it('does not move a list which fits', async () => {
    await create();
    resize(200, 200);
    resize(300, 120);
    expect(animations).toEqual([]);
  });

  it('rests at the top, glides down until the last row shows, rests and glides back, again and again', async () => {
    await create();
    // 64 px at 16 px a rem: 4 rem, 2 s at 2 rem a second; 3 s rests
    resize(200, 264);
    expect(animations.length).toBe(1);
    const [{ keyframes, options }] = animations;
    expect(options).toEqual({ duration: 10_000, iterations: Infinity });
    expect(keyframes).toEqual([
      { offset: 0, transform: 'translateY(0)' },
      { offset: 0.3, transform: 'translateY(0)', easing: 'ease-in-out' },
      { offset: 0.5, transform: 'translateY(-64px)' },
      { offset: 0.8, transform: 'translateY(-64px)', easing: 'ease-in-out' },
      { offset: 1, transform: 'translateY(0)' },
    ]);
  });

  it('glides at the same pace in rem on a larger screen', async () => {
    await create();
    document.documentElement.style.fontSize = '32px';
    resize(400, 528);
    expect(animations[0].options.duration).toBe(10_000);
    expect(animations[0].keyframes[2]['transform']).toBe('translateY(-128px)');
  });

  it('starts again when the part which does not fit changes, and stops once the list fits', async () => {
    await create();
    resize(200, 264);
    // Another size with the same overflow (the window and the rows both grew): the glide goes on
    resize(300, 364);
    expect(animations.length).toBe(1);
    // Smaller rows, or more of them
    resize(300, 400);
    expect(animations.length).toBe(2);
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(animations[1].keyframes[2]['transform']).toBe('translateY(-100px)');
    // A larger window: it fits
    resize(500, 400);
    expect(animations.length).toBe(2);
    expect(animations[1].cancel).toHaveBeenCalled();
    // And no longer
    resize(200, 400);
    expect(animations.length).toBe(3);
  });

  it('jumps a page at a time instead of gliding, on a device which asks for reduced motion', async () => {
    await create();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    }));
    // 64 px over a 200 px window: one jump down, one up
    resize(200, 264);
    expect(animations[0].keyframes.map((frame) => frame.easing)).toEqual([
      undefined,
      'steps(1, end)',
      undefined,
      'steps(1, end)',
      undefined,
    ]);
    // 400 px over 100 px: jumps of at most 75 px, so every row shows whole at some point
    resize(100, 500);
    expect(animations[1].keyframes[1].easing).toBe('steps(6, end)');
    expect(animations[1].options.duration).toBe(31_000);
  });

  it('stops when the list goes away', async () => {
    await create();
    resize(200, 264);
    fixture.componentInstance.shown.set(false);
    await settle(fixture);
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(FakeObserver.all[0].disconnected).toBe(true);
  });

  it('just stops watching when it goes away without moving', async () => {
    await create();
    fixture.componentInstance.shown.set(false);
    await settle(fixture);
    expect(FakeObserver.all[0].disconnected).toBe(true);
  });
});
