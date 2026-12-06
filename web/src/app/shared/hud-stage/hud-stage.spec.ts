import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { HudStage, hudScale } from './hud-stage';

describe('HudStage', () => {
  const resize = (width: number, height: number) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    window.dispatchEvent(new Event('resize'));
  };
  const root = () => TestBed.inject(DOCUMENT).documentElement;

  it('fits the 1920 × 1080 layout by the smaller side', () => {
    expect(hudScale(1920, 1080)).toBe(1);
    expect(hudScale(3840, 2160)).toBe(2);
    expect(hudScale(2560, 1080)).toBe(1);
    expect(hudScale(1600, 1200)).toBeCloseTo(0.8333, 4);
    expect(hudScale(1280, 720)).toBeCloseTo(0.6667, 4);
  });

  it('scales the rem of the page and gives the extra room to the layout', async () => {
    resize(1600, 1200);
    const fixture = TestBed.createComponent(HudStage);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.scale()).toBeCloseTo(0.8333, 4);
    expect(root().style.fontSize).toBe(`${(16 * 1600) / 1920}px`);
    expect(host.style.getPropertyValue('--hud-width')).toBe('120rem');
    expect(host.style.getPropertyValue('--hud-height')).toBe('90rem');
    expect(fixture.componentInstance.rem()).toEqual({ width: 120, height: 90 });

    resize(2560, 1080);
    await fixture.whenStable();
    expect(root().style.fontSize).toBe('16px');
    expect(fixture.componentInstance.size()).toEqual({ width: 2560, height: 1080 });
    expect(host.style.getPropertyValue('--hud-width')).toBe('160rem');
    expect(host.style.getPropertyValue('--hud-scale')).toBe('1');

    // A minimized window keeps its last size
    resize(0, 0);
    await fixture.whenStable();
    expect(root().style.fontSize).toBe('16px');

    fixture.destroy();
    expect(root().style.fontSize).toBe('');
  });
});
