import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { setWindow } from '../../../testing/window';
import { HudStage, hudScale, hudZoom, pageZoom, WindowMetrics } from './hud-stage';

/** A Chromium window of `width` × `height` px at `zoom` on a display at `display` scale, with `bars` px of its own. */
function chromium(
  width: number,
  height: number,
  zoom: number,
  display = 1,
  bars = { width: 0, height: 0 },
): WindowMetrics {
  return {
    innerWidth: Math.round((width - bars.width) / zoom),
    innerHeight: Math.round((height - bars.height) / zoom),
    outerWidth: width,
    outerHeight: height,
    devicePixelRatio: display * zoom,
  };
}

describe('HudStage', () => {
  const root = () => TestBed.inject(DOCUMENT).documentElement;

  it('fits the 1920 × 1080 layout by the smaller side', () => {
    expect(hudScale(1920, 1080)).toBe(1);
    expect(hudScale(3840, 2160)).toBe(2);
    expect(hudScale(2560, 1080)).toBe(1);
    expect(hudScale(1600, 1200)).toBeCloseTo(0.8333, 4);
    expect(hudScale(1280, 720)).toBeCloseTo(0.6667, 4);
  });

  it('reads the page zoom of a full screen window on any display scale', () => {
    for (const display of [1, 1.25, 1.5, 2]) {
      for (const zoom of [
        0.25,
        1 / 3,
        0.5,
        2 / 3,
        0.75,
        0.8,
        0.9,
        1,
        1.1,
        1.25,
        1.5,
        1.75,
        2,
        3,
        5,
      ]) {
        expect(pageZoom(chromium(1920, 1080, zoom, display))).toBeCloseTo(zoom, 5);
      }
    }
    // A zoom set in the browser's settings, between the steps of Ctrl + and −
    expect(pageZoom(chromium(1600, 1000, 1.2, 1.5))).toBeCloseTo(1.2, 5);
  });

  it('reads the page zoom of a window with the browser bars', () => {
    // Edge at 150 % display scale: the tabs and the address bar, borders 22 px wide (measured)
    const edge = { width: 22, height: 138 };
    expect(pageZoom(chromium(1600, 1000, 1, 1.5, edge))).toBe(1);
    expect(pageZoom(chromium(1600, 1000, 0.8, 1.5, edge))).toBeCloseTo(0.8, 5);
    expect(pageZoom(chromium(1600, 1000, 1.5, 1.5, edge))).toBeCloseTo(1.5, 5);
    // Edge on a display at 125 %, its window 1601 × 1001 px (measured): the page at 125 % and at 80 %
    const measured = { outerWidth: 1601, outerHeight: 1001 };
    expect(
      pageZoom({ ...measured, innerWidth: 1263, innerHeight: 690, devicePixelRatio: 1.5625 }),
    ).toBe(1.25);
    expect(
      pageZoom({ ...measured, innerWidth: 1973, innerHeight: 1078, devicePixelRatio: 1 }),
    ).toBe(0.8);
    // A maximized window whose invisible borders reach out of the screen, at 100 % with a rounded pixel ratio
    expect(
      pageZoom({
        ...chromium(1936, 1168, 1, 1, { width: 16, height: 88 }),
        devicePixelRatio: 1.0000000298023224,
      }),
    ).toBe(1);
  });

  it('does not take a side panel or the developer tools for a zoom', () => {
    // The developer tools take 700 px of the width: the height still tells
    const tools = { width: 700, height: 90 };
    for (const display of [1, 1.25, 1.5]) {
      expect(pageZoom(chromium(1920, 1080, 1, display, tools))).toBe(1);
      expect(pageZoom(chromium(1920, 1080, 1.25, display, tools))).toBeCloseTo(1.25, 5);
    }
    // Docked below: the width tells
    expect(pageZoom(chromium(1920, 1080, 1, 1.25, { width: 0, height: 500 }))).toBe(1);
    // Both: on a display at 100 % a larger zoom would need a display scale below 100 %
    expect(pageZoom(chromium(1920, 1080, 1, 1, { width: 700, height: 500 }))).toBe(1);
  });

  it('keeps the page as it is when the zoom cannot be told', () => {
    // Firefox measures the outer size in CSS px, a minimized or embedded window has none
    expect(pageZoom({ ...chromium(1920, 1080, 1.25), mozInnerScreenX: 0 } as WindowMetrics)).toBe(
      1,
    );
    expect(pageZoom({ ...chromium(1920, 1080, 1.25), outerWidth: 0 })).toBe(1);
    expect(pageZoom({ ...chromium(1920, 1080, 1.25), outerHeight: 0 })).toBe(1);
    // A pixel ratio no display scale explains (a window smaller than its page)
    expect(pageZoom({ ...chromium(1920, 1080, 1), outerWidth: 100 })).toBe(1);
  });

  it('follows the zoom from 50 % to 125 %', () => {
    expect(hudZoom(chromium(1920, 1080, 0.25))).toBe(0.5);
    expect(hudZoom(chromium(1920, 1080, 2 / 3))).toBeCloseTo(2 / 3, 5);
    expect(hudZoom(chromium(1920, 1080, 1.1))).toBeCloseTo(1.1, 5);
    expect(hudZoom(chromium(1920, 1080, 1.5))).toBe(1.25);
  });

  it('scales the rem of the page and gives the extra room to the layout', async () => {
    setWindow(1600, 1200);
    const fixture = TestBed.createComponent(HudStage);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.scale()).toBeCloseTo(0.8333, 4);
    expect(root().style.fontSize).toBe(`${(16 * 1600) / 1920}px`);
    expect(host.style.getPropertyValue('--hud-width')).toBe('120rem');
    expect(host.style.getPropertyValue('--hud-height')).toBe('90rem');
    expect(fixture.componentInstance.rem()).toEqual({ width: 120, height: 90 });

    setWindow(2560, 1080);
    await fixture.whenStable();
    expect(root().style.fontSize).toBe('16px');
    expect(fixture.componentInstance.size()).toEqual({ width: 2560, height: 1080 });
    expect(host.style.getPropertyValue('--hud-width')).toBe('160rem');
    expect(host.style.getPropertyValue('--hud-scale')).toBe('1');

    // A minimized window keeps its last size
    setWindow(0, 0);
    await fixture.whenStable();
    expect(root().style.fontSize).toBe('16px');

    fixture.destroy();
    expect(root().style.fontSize).toBe('');
  });

  it('follows the page zoom: larger with less room when zoomed in, smaller with more room when zoomed out', async () => {
    setWindow(1920, 1080, 1.25);
    const fixture = TestBed.createComponent(HudStage);
    await fixture.whenStable();
    const stage = fixture.componentInstance;
    // 1rem stays 16 CSS px, which the zoom shows as 20 px: the room is 96 × 54 rem
    expect(stage.zoom()).toBe(1.25);
    expect(root().style.fontSize).toBe('16px');
    expect(stage.rem()).toEqual({ width: 96, height: 54 });
    expect(stage.size()).toEqual({ width: 1536, height: 864 });

    setWindow(1600, 1200, 0.8);
    await fixture.whenStable();
    expect(stage.zoom()).toBeCloseTo(0.8, 5);
    // 1rem is the size of 100 % in CSS px, which the zoom shows smaller
    expect(parseFloat(root().style.fontSize)).toBeCloseTo((16 * 1600) / 1920, 5);
    expect(stage.rem().width).toBeCloseTo(150, 5);
    expect(stage.rem().height).toBeCloseTo(112.5, 5);

    // Beyond 125 % the page grows with the zoom, the layout keeps the room of 125 %
    setWindow(1920, 1080, 2);
    await fixture.whenStable();
    expect(stage.zoom()).toBe(1.25);
    expect(root().style.fontSize).toBe('10px');
    expect(stage.rem()).toEqual({ width: 96, height: 54 });
  });
});
