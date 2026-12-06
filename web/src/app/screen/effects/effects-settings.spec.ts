import { TestBed } from '@angular/core/testing';
import { EffectsSettings, qualityKey } from './effects-settings';

describe('EffectsSettings', () => {
  const open = (search = '') => {
    history.replaceState(null, '', `/screen/x${search}`);
    return TestBed.inject(EffectsSettings);
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  });

  it('draws the effects at high quality with the best renderer by default', () => {
    const settings = open();
    expect(settings.quality).toBe('high');
    expect(settings.kinds).toEqual(['webgpu', 'webgl2', '2d']);
  });

  it('keeps the quality asked for in the address on the device', () => {
    expect(open('?effects=low').quality).toBe('low');
    expect(localStorage.getItem(qualityKey)).toBe('low');
    TestBed.resetTestingModule();
    expect(open().quality).toBe('low');
    TestBed.resetTestingModule();
    expect(open('?effects=off').quality).toBe('off');
  });

  it('ignores qualities it does not know', () => {
    expect(open('?effects=ultra').quality).toBe('high');
    localStorage.setItem(qualityKey, 'ultra');
    TestBed.resetTestingModule();
    expect(open().quality).toBe('high');
  });

  it('draws with low quality on a device which asks for reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    }));
    expect(open().quality).toBe('low');
  });

  it('tries the renderer of the address first, then the simpler ones', () => {
    expect(open('?renderer=webgl2').kinds).toEqual(['webgl2', '2d']);
    TestBed.resetTestingModule();
    expect(open('?renderer=2d').kinds).toEqual(['2d']);
    TestBed.resetTestingModule();
    expect(open('?renderer=vulkan').kinds).toEqual(['webgpu', 'webgl2', '2d']);
  });
});
