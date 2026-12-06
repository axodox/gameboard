import { TestBed } from '@angular/core/testing';
import { ScoreEventView } from '../../core/api/models';
import { FakeRenderer } from '../../../testing/effects';
import { at, ScreenBed, screenMatch, screenView } from '../../../testing/screen';
import { blueId, orangeId, settle } from '../../../testing/team';
import { qualityKey } from './effects-settings';
import { Kind, stride } from './particles';
import { createRenderer } from './renderer';
import { ANIMATION_FRAMES, EFFECTS_RENDERER } from './screen-effects';

describe('ScreenEffects', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  const effects = () => bed.get('app-screen-effects');
  const renderer = (index = 0) => bed.renderers[index].renderer!;
  /** Runs `count` frames, 16 ms apart from `from` (ms). */
  const frames = (count: number, from = 0) => {
    for (let i = 0; i < count; i++) bed.frames.run(from + i * 16);
  };
  const kinds = (writes: { data: number[] }[]) =>
    writes.flatMap(({ data }) =>
      Array.from({ length: data.length / stride }, (_, i) => data[i * stride + 7]),
    );

  it('draws with the best renderer, frame by frame, and says how many particles are alive', async () => {
    await bed.open(screenView());
    expect(bed.renderers[0].options).toMatchObject({
      quality: 'high',
      kinds: ['webgpu', 'webgl2', '2d'],
    });
    expect(effects().dataset['renderer']).toBe('webgpu');
    expect(effects().getAttribute('aria-hidden')).toBe('true');
    // The particles draw: no gradient stands in for them
    expect(bed.element.querySelector('app-ambient-gradient')).toBeNull();
    frames(29);
    expect(renderer().backBackend.frames).toHaveLength(29);
    expect(effects().dataset['particles']).toBeUndefined();
    frames(1, 1000);
    expect(Number(effects().dataset['particles'])).toBeGreaterThan(0);
    // The canvases are sized for the window, the screen is measured in reference px
    expect(renderer().sizes).toEqual([[1024, 768]]);
    expect(renderer().backBackend.frames[0]).toMatchObject({ width: 1920, height: 1440 });
  });

  it('draws no fire while the screen waits for the event, and the stream once it arrives', async () => {
    await bed.open(null);
    frames(60);
    expect(renderer().backBackend.frames).toHaveLength(60);
    expect(renderer().backBackend.writes).toEqual([]);
    bed.hubs.last.connect(screenView());
    await settle(bed.fixture);
    frames(60, 1000);
    expect(renderer().backBackend.writes.length).toBeGreaterThan(0);
  });

  it('bursts the scores of the running match on its team’s side', async () => {
    await bed.open(screenView());
    frames(1);
    const log: ScoreEventView[] = [
      { id: 'e1', time: at(0), teamId: orangeId, memberId: 'm1', points: 200 },
      { id: 'e2', time: at(0), teamId: blueId, memberId: null, points: -20 },
    ];
    await bed.push(screenView({ match: screenMatch({ log }) }));
    const before = renderer().backBackend.writes.length;
    frames(1, 16);
    const spawned = kinds(renderer().backBackend.writes.slice(before));
    expect(spawned.filter((kind) => kind === Kind.flame).length).toBeGreaterThanOrEqual(60);
    expect(spawned.filter((kind) => kind === Kind.ash).length).toBeGreaterThanOrEqual(14);
  });

  it('burns the avatars where the screen shows them', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 600, width: 38, height: 38 }),
    );
    await bed.open(screenView());
    frames(60);
    // The members of the scoreboard but the one switched off (Bence)
    const halos = renderer().frontBackend.writes[0].data;
    const glowing = Array.from({ length: halos.length / stride }, (_, i) => halos[i * stride + 5]);
    expect(glowing.filter((life) => life > 0)).toHaveLength(3);
    expect(kinds(renderer().frontBackend.writes)).toContain(Kind.lick);
  });

  it('shows the gradient instead of the particles when the device turned the effects off', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.setItem(qualityKey, 'off');
    await bed.open(screenView());
    localStorage.removeItem(qualityKey);
    expect(effects().dataset['renderer']).toBe('off');
    expect(bed.renderers).toEqual([]);
    expect(bed.frames.pending.size).toBe(0);
    expect(bed.get('app-ambient-gradient').querySelectorAll('.side')).toHaveLength(2);
    expect(info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('switched off'));
  });

  it('shows the gradient in the teams’ colors when the browser cannot draw the effects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    bed.makeRenderer = async () => null;
    await bed.open(screenView());
    expect(effects().dataset['renderer']).toBe('none');
    expect(bed.frames.pending.size).toBe(0);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('no renderer works'));
    const [left, right] = Array.from(bed.get('app-ambient-gradient').querySelectorAll<HTMLElement>('.side'));
    expect(left.style.getPropertyValue('--glow')).toBe('rgba(255, 138, 61, 0.24)');
    expect(right.style.getPropertyValue('--glow')).toBe('rgba(61, 165, 255, 0.24)');
    expect(right.classList).toContain('right');
  });

  it('shows the gradient once every kind of renderer was lost', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    bed.makeRenderer = async (kinds) => (kinds[0] === '2d' ? null : new FakeRenderer(kinds[0]));
    await bed.open(screenView());
    bed.renderers[0].options.lost('webgpu');
    await settle(bed.fixture);
    bed.renderers[1].options.lost('webgl2');
    await settle(bed.fixture);
    expect(bed.renderers[2].options.kinds).toEqual(['2d']);
    expect(effects().dataset['renderer']).toBe('none');
    expect(bed.element.querySelector('app-ambient-gradient')).not.toBeNull();
  });

  it('takes the next kind of renderer when the GPU is lost', async () => {
    await bed.open(screenView());
    frames(1);
    const first = renderer();
    bed.renderers[0].options.lost('webgpu');
    await settle(bed.fixture);
    expect(first.destroyed).toBe(true);
    expect(bed.renderers[1].options.kinds).toEqual(['webgl2', '2d']);
    expect(effects().dataset['renderer']).toBe('webgl2');
    // The old renderer cannot take the new one down
    bed.renderers[0].options.lost('webgpu');
    await settle(bed.fixture);
    expect(bed.renderers).toHaveLength(2);
    frames(1, 100);
    expect(renderer(1).backBackend.frames).toHaveLength(1);
    expect(first.backBackend.frames).toHaveLength(1);
  });

  it('takes the next kind when the GPU is lost while the renderer is still being made', async () => {
    const first = new FakeRenderer('webgpu');
    bed.makeRenderer = async (kinds) => {
      if (kinds[0] !== 'webgpu') return new FakeRenderer(kinds[0]);
      bed.renderers[0].options.lost('webgpu');
      return first;
    };
    await bed.open(screenView());
    await settle(bed.fixture);
    expect(first.destroyed).toBe(true);
    expect(bed.renderers).toHaveLength(2);
    expect(bed.renderers[1].options.kinds).toEqual(['webgl2', '2d']);
    expect(effects().dataset['renderer']).toBe('webgl2');
    frames(1);
    expect(renderer(1).backBackend.frames).toHaveLength(1);
    expect(first.backBackend.frames).toHaveLength(0);
  });

  it('keeps a renderer when only a kind which failed before it lost its GPU', async () => {
    bed.makeRenderer = async () => {
      // WebGPU failed while its device was lost, WebGL 2 was made instead
      bed.renderers[0].options.lost('webgpu');
      return new FakeRenderer('webgl2');
    };
    await bed.open(screenView());
    // Its device's loss may also arrive once WebGL 2 draws
    bed.renderers[0].options.lost('webgpu');
    await settle(bed.fixture);
    expect(bed.renderers).toHaveLength(1);
    expect(renderer().destroyed).toBe(false);
    expect(effects().dataset['renderer']).toBe('webgl2');
  });

  it('stops drawing with the screen, also when it closes before the renderer is made', async () => {
    await bed.open(screenView());
    frames(1);
    bed.fixture.destroy();
    expect(renderer().destroyed).toBe(true);
    expect(bed.frames.pending.size).toBe(0);

    let finish!: (renderer: FakeRenderer) => void;
    bed.makeRenderer = () => new Promise((resolve) => (finish = resolve));
    await bed.open(screenView());
    bed.fixture.destroy();
    const late = new FakeRenderer();
    finish(late);
    await vi.waitFor(() => expect(late.destroyed).toBe(true));
    expect(bed.frames.pending.size).toBe(0);
  });

  it('draws on the browser’s animation frames with the real renderers outside the tests', () => {
    TestBed.resetTestingModule();
    const frames = TestBed.inject(ANIMATION_FRAMES);
    expect(TestBed.inject(EFFECTS_RENDERER)).toBe(createRenderer);
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(7);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const callback = () => undefined;
    expect(frames.request(callback)).toBe(7);
    expect(request).toHaveBeenCalledWith(callback);
    frames.cancel(7);
    expect(cancel).toHaveBeenCalledWith(7);
  });
});
